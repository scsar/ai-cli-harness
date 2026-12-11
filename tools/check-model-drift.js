#!/usr/bin/env node
// Post-hoc transcript audit: detect whether the assistant model changed mid-session.
// Exit codes: 0 = single model (matches --expect if given), 1 = drift or mismatch, 2 = UNKNOWN (unreadable/unsupported/0 turns).
// Usage: node tools/check-model-drift.js --transcript <path.jsonl> [--expect <model>] [--json]
const fs = require('fs');

function extractAssistantTurn(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.isSidechain === true || entry.isApiErrorMessage === true) return null;
  let model = null;
  let id = null;
  if (entry.type === 'assistant' && entry.message && typeof entry.message === 'object') {
    model = entry.message.model;
    id = entry.message.id || null;
  } else if (entry.role === 'assistant') {
    model = entry.model;
    id = entry.id || null;
  } else {
    return null;
  }
  if (typeof model !== 'string') return null;
  const trimmed = model.trim();
  if (!trimmed || trimmed === '<synthetic>') return null;
  const timestamp = typeof entry.timestamp === 'string' ? entry.timestamp : null;
  return { model: trimmed, id: typeof id === 'string' && id ? id : null, timestamp };
}

function makeResult(status, exitCode, reason, extra = {}) {
  return { status, exitCode, reason, turns: 0, models: [], transitions: [], expect: null, malformedLines: 0, ...extra };
}

function auditTranscript(filePath, opts = {}) {
  const expect = typeof opts.expect === 'string' && opts.expect.trim() ? opts.expect.trim() : null;
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  } catch (e) {
    return makeResult('unknown', 2, e.code || e.message || 'unreadable file', { expect });
  }
  const lines = raw.split(/\r?\n/);
  let parsedLines = 0;
  let malformedLines = 0;
  let turns = 0;
  let lastModel = null;
  const seenIds = new Map();
  const models = [];
  const transitions = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let entry;
    try { entry = JSON.parse(trimmed); parsedLines++; }
    catch { malformedLines++; continue; }
    const turn = extractAssistantTurn(entry);
    if (!turn) continue;
    if (turn.id && seenIds.get(turn.id) === turn.model) continue;
    if (turn.id) seenIds.set(turn.id, turn.model);
    turns++;
    if (!models.includes(turn.model)) models.push(turn.model);
    if (lastModel && turn.model !== lastModel) {
      transitions.push({ turn: turns, from: lastModel, to: turn.model, timestamp: turn.timestamp });
    }
    lastModel = turn.model;
  }

  const base = { turns, models, transitions, expect, malformedLines };
  if (parsedLines === 0) {
    return makeResult('unknown', 2, malformedLines ? 'no valid JSON lines' : 'empty transcript', base);
  }
  if (turns === 0) {
    return makeResult('unknown', 2, 'no assistant model turns found (unsupported format or empty session)', base);
  }
  if (transitions.length > 0) {
    return makeResult('drift', 1, `${transitions.length} model transition(s)`, base);
  }
  if (expect && models[0] !== expect) {
    return makeResult('mismatch', 1, `expected ${expect}, got ${models[0]}`, base);
  }
  if (malformedLines > 0) {
    return makeResult('unknown', 2, `${malformedLines} malformed JSONL line(s)`, base);
  }
  return makeResult('ok', 0, 'single model', base);
}

function parseArgs(argv) {
  const out = { transcript: '', expect: '', json: false, error: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') { out.json = true; continue; }
    const eq = a.match(/^--(transcript|expect)=(.*)$/);
    if (eq) {
      if (!eq[2]) { out.error = `empty value for --${eq[1]}`; return out; }
      out[eq[1]] = eq[2];
      continue;
    }
    if (a === '--transcript' || a === '--expect') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) { out.error = `missing value for ${a}`; return out; }
      out[a.slice(2)] = next;
      i++;
      continue;
    }
    out.error = `unknown argument: ${a}`;
    return out;
  }
  return out;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (args.error || !args.transcript) {
    const res = makeResult('unknown', 2, args.error || 'missing --transcript');
    if (args.json) console.log(JSON.stringify(res));
    else console.error(`model-drift: UNKNOWN (${res.reason})`);
    process.exit(2);
  }
  const res = auditTranscript(args.transcript, { expect: args.expect });
  if (args.json) {
    console.log(JSON.stringify(res));
  } else if (res.status === 'unknown') {
    console.error(`model-drift: UNKNOWN (${res.reason})`);
  } else if (res.status === 'drift') {
    const hops = res.transitions.map(t => `turn ${t.turn}: ${t.from} -> ${t.to}`).join(', ');
    console.log(`model-drift: DRIFT (${res.turns} turns; ${hops})`);
  } else if (res.status === 'mismatch') {
    console.log(`model-drift: MISMATCH (${res.reason}; ${res.turns} turns)`);
  } else {
    console.log(`model-drift: OK (${res.models[0]}, ${res.turns} turns)`);
  }
  process.exit(res.exitCode);
}

module.exports = { auditTranscript, extractAssistantTurn };
