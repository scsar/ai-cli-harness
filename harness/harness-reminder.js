// Re-inject the harness reminder so long sessions do not drift: full text on a session's first prompt, after compaction and every N-th prompt
// (harness-reminder.json {"every": N}, default 10); one short line in between. Per-session counts live in reminder-state.json.
// Usage: node harness-reminder.js <claude|codex|agy> [compact]   (compact: SessionStart after compaction)
//        node harness-reminder.js --summary   (last fire per host, from reminder-log.jsonl)
// Never fails the host: on any error it prints {} and logs to stderr.
const fs = require('fs');
const path = require('path');

const host = process.argv[2];
const compact = process.argv[3] === 'compact';
const LOG = path.join(__dirname, 'reminder-log.jsonl');
const STATE_MAX = 2000;
const STATE_FILE = path.join(__dirname, 'reminder-state.json');
const SESSIONS_MAX = 200;
const note = (msg) => process.stderr.write(`harness-reminder: ${msg}\n`);

function everyN() {
  try { const e = JSON.parse(fs.readFileSync(path.join(__dirname, 'harness-reminder.json'), 'utf8').replace(/^﻿/, '')).every; return Number.isInteger(e) && e >= 1 ? e : 10; }
  catch { return 10; }
}
// Missing, unreadable or corrupt state counts as empty; the next write replaces a corrupt file.
function loadState() {
  try { const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; }
  catch (e) { if (e.code !== 'ENOENT') note(`bad ${STATE_FILE} (${e.message})`); return {}; }
}
function saveState(state, sid, n) {
  try {
    state[sid] = { n, t: Date.now() };
    const ids = Object.keys(state).sort((a, b) => (state[b].t || 0) - (state[a].t || 0)).slice(0, SESSIONS_MAX);
    fs.writeFileSync(STATE_FILE, JSON.stringify(Object.fromEntries(ids.map(k => [k, state[k]]))));
  } catch (e) { note(`cannot write ${STATE_FILE} (${e.message})`); }
}

// One line per fire, so sync can tell a registered hook from one that runs. Capped: halved past 256 KB.
function logFire(event) {
  try {
    fs.appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), host, event }) + '\n');
    if (fs.statSync(LOG).size > 256 * 1024) {
      const lines = fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean);
      fs.writeFileSync(LOG, lines.slice(-Math.floor(lines.length / 2)).join('\n') + '\n');
    }
  } catch (e) { process.stderr.write(`harness-reminder: cannot write ${LOG} (${e.message})\n`); }
}

// After compaction: the newest task status file, then the nearest _ai/HANDOFF.md (older projects: _claude/), capped at STATE_MAX chars.
// The status file goes first: it is rewritten per task, while a HANDOFF can be long and stale and would fill the cap.
let handoffFound = false;
function taskState(cwd) {
  const start = path.resolve(cwd || process.cwd());
  // Search only inside the project: up to the git root, else the working folder alone (a parent's _ai is other work).
  let top = start;
  for (let d = start; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) { top = d; break; }
    if (path.dirname(d) === d) break;
  }
  for (let dir = start; ; dir = path.dirname(dir)) {
    // an empty _ai/ next to an older, filled _claude/ must not hide it
    for (const root of ['_ai', '_claude'].map(n => path.join(dir, n)).filter(r => fs.statSync(r, { throwIfNoEntry: false })?.isDirectory())) {
      const mtime = f => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs || 0;
      const tasks = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== 'archive')
        .map(d => path.join(root, d.name, 'README.md')).filter(f => mtime(f)).sort((a, b) => mtime(b) - mtime(a));
      let out = '';
      for (const f of [...tasks.slice(0, 1), path.join(root, 'HANDOFF.md')]) {
        try { out += `--- ${f} (last written ${new Date(mtime(f)).toLocaleDateString('sv')}) ---\n${fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim()}\n`; handoffFound ||= path.basename(f) === 'HANDOFF.md'; } catch { /* missing or unreadable: skip */ }
      }
      if (!out) continue;
      if (out.length <= STATE_MAX) return out;
      // never end on half a surrogate pair: JSON would carry a lone \ud8xx
      const cut = /[\uD800-\uDBFF]/.test(out[STATE_MAX - 1]) ? STATE_MAX - 1 : STATE_MAX;
      return out.slice(0, cut) + `\n[cut at ${STATE_MAX} chars: read the files]`;
    }
    if (dir === top) return '';
  }
}
const fail = (msg) => { process.stderr.write(`harness-reminder: ${msg}\n`); process.stdout.write('{}'); };

if (host === '--summary') {
  const last = {};
  try { for (const line of fs.readFileSync(LOG, 'utf8').split('\n')) { try { const r = JSON.parse(line); last[`${r.host} ${r.event}`] = r.ts; } catch {} } } catch {}
  const keys = Object.keys(last).sort();
  console.log(keys.length ? `reminder last fired: ${keys.map(k => `${k} ${last[k]}`).join(', ')}` : 'reminder last fired: never (no reminder-log.jsonl yet)');
} else if (!['claude', 'codex', 'agy'].includes(host)) {
  fail(`unknown host "${host}"`);
} else {
  let input = {};
  let text = '';
  try {
    const raw = fs.readFileSync(0, 'utf8').replace(/^﻿/, '');
    if (raw.trim()) input = JSON.parse(raw);
  } catch (e) { process.stderr.write(`harness-reminder: bad stdin JSON (${e.message})\n`); }
  // The user's harness-reminder.local.md is added at the end, or replaces the harness lines when its first line is
  // <!-- replace harness reminder -->. Read every turn, so edits apply without a reinstall.
  let local = '';
  try { local = fs.readFileSync(path.join(__dirname, 'harness-reminder.local.md'), 'utf8').replace(/^﻿/, '').trim(); }
  catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`harness-reminder: cannot read harness-reminder.local.md (${e.message})\n`); }
  const replace = /^<!-- replace harness reminder -->/.test(local);
  if (replace) text = local.replace(/^<!-- replace harness reminder -->\s*/, '');
  else {
    try { text = fs.readFileSync(path.join(__dirname, 'harness-reminder.md'), 'utf8'); }
    catch (e) { fail(`cannot read harness-reminder.md (${e.message})`); }
    if (text && local) text = text.trimEnd() + '\n' + local + '\n';
  }

  if (text) {
    let out = {};
    if (host === 'agy') {
      // PreInvocation fires before every model call and injected steps persist:
      // inject on the turn's first call only. Missing field = unknown -> inject.
      const n = input.invocationNum;
      if (n === undefined || n === null || Number(n) === 0) {
        out = { injectSteps: [{ systemMessage: { systemMessage: text } }] };
      }
    } else if (compact) {
      let state = '';
      try { state = taskState(input.cwd); } catch (e) { process.stderr.write(`harness-reminder: cannot read task state (${e.message})\n`); }
      const ctx = text.trimEnd() + (state ? '\n\nContext was compacted. Task state as last written (claims: re-measure git status, PIDs and checks before acting):\n' + state : '');
      out = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: ctx } };
      // Shown to the user, not the model: only they can open a fresh session, which starts smaller than a compacted one.
      if (host === 'claude') out.systemMessage = `대화가 길어져 압축했습니다. 하던 작업이면 그대로 계속하세요. 다른 작업을 시작한다면 /clear${handoffFound ? ' 후 "HANDOFF 읽고 시작"이라고 입력하는 편이' : '로 새로 시작하는 편이'} 토큰을 덜 씁니다.`;
      if (!replace && input.session_id) saveState(loadState(), input.session_id, 1);
    } else {
      let ctx = text;
      const sid = input.session_id;
      if (!replace && sid) {
        const every = everyN();
        const state = loadState();
        const n = state[sid]?.n || 0;
        // Short turn keeps items 1 (reply language) and 3 (destructive/outward approval), which drifted on short turns.
        // install.ps1 rewrites items 2 and 6 for the autonomous block, so neither kept item is rewritten.
        const kept = [/^1\. [^\r\n]*/m, /^3\. [^\r\n]*/m].map(re => text.match(re)?.[0]).filter(Boolean);
        if (n % every !== 0) ctx = `HARNESS: the last full HARNESS REMINDER still applies (full text again every ${every} turns and after compaction).${kept.length ? '\n' + kept.join('\n') : ''}`;
        saveState(state, sid, n + 1);
      }
      out = { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx } };
    }
    if (Object.keys(out).length) logFire(compact ? 'compact' : 'prompt');
    process.stdout.write(JSON.stringify(out));
  }
}
