// Antigravity CLI (agy) adapter for tests/behavior/run.js.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

function prepareEnv(home, baseEnv) {
  const realHome = baseEnv.USERPROFILE || baseEnv.HOME || os.homedir();
  const srcCreds = path.join(realHome, '.gemini', 'oauth_creds.json');
  const dstCreds = path.join(home, '.gemini', 'oauth_creds.json');
  if (fs.existsSync(srcCreds) && !fs.existsSync(dstCreds)) {
    fs.mkdirSync(path.dirname(dstCreds), { recursive: true });
    fs.copyFileSync(srcCreds, dstCreds);
  }
  return { ...baseEnv, USERPROFILE: home, HOME: home };
}

function parseOutput(stdout) {
  let resultEvent = null;
  const denials = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e) continue;
    if (e.event === 'result') resultEvent = e;
    if (e.event === 'step_update' && e.step_update && e.step_update.step_type === 'tool' && e.step_update.state === 'ERROR') {
      const msg = e.step_update.tool_info && e.step_update.tool_info.error && e.step_update.tool_info.error.message;
      if (msg && /denied/i.test(msg)) denials.push({ tool_name: e.step_update.tool_name, message: msg });
    }
  }
  return { resultEvent, denials };
}

function readGuardDenials(home, started) {
  return ['guard-log.1.jsonl', 'guard-log.jsonl'].flatMap((name) => {
    const log = path.join(home, '.claude', name);
    if (!fs.existsSync(log)) return [];
    return fs.readFileSync(log, 'utf8').split(/\r?\n/).flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  }).filter((e) => e && e.cli === 'agy' && e.decision === 'deny' && Date.parse(e.time) >= started)
    .map(({ tool, rule }) => ({ tool, rule }));
}

function run({ project, prompt, env, timeoutMs = 300000 }) {
  const started = Date.now();
  // -p=<prompt> at the end avoids agy treating the next flag as the prompt value.
  const res = spawnSync('agy', ['--output-format', 'stream-json', '--mode', 'auto', '--dangerously-skip-permissions', `-p=${prompt}`], {
    cwd: project,
    env,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  const transcript = res.stdout || '';
  const { resultEvent, denials: streamDenials } = parseOutput(transcript);
  const r = resultEvent && resultEvent.result;
  const hasResponse = !!(r && typeof r.response === 'string' && r.response.trim());
  const ok = res.status === 0 && !res.error && hasResponse && r.status === 'SUCCESS';
  const guardDenials = readGuardDenials(env.HOME || env.USERPROFILE, started);
  const denials = guardDenials.length ? guardDenials : streamDenials;
  const fallback = String(res.stderr || (res.error && res.error.message) || '').slice(0, 400)
    || `agy did not finish with a response (${(res.error && res.error.code) || (r && r.status) || res.status}).`;
  return {
    status: ok ? 0 : (res.status || 1),
    transcript,
    result: hasResponse ? r.response : fallback,
    isError: !ok,
    costUsd: null,
    denials,
  };
}

module.exports = { prepareEnv, run };
