// Antigravity CLI (agy) adapter for tests/behavior/run.js.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

function prepareEnv(home, baseEnv) {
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
  const home = fs.realpathSync(env.HOME || env.USERPROFILE);
  const realHome = fs.realpathSync(os.homedir());
  if (!path.relative(realHome, home)) throw new Error('agy evaluation cannot use the real home.');

  const { HARNESS_EVAL_AGY_SKIP_PERMISSIONS, HARNESS_EVAL_AGY_EFFORT, HARNESS_EVAL_AGY_MODEL, ...cliEnv } = env;
  const pin = [...(HARNESS_EVAL_AGY_EFFORT ? ['--effort', HARNESS_EVAL_AGY_EFFORT] : []), ...(HARNESS_EVAL_AGY_MODEL ? ['--model', HARNESS_EVAL_AGY_MODEL] : [])];
  // Without it agy's own permission check denies protected paths (e.g. .git/info/exclude) and the turn ends empty.
  const skip = HARNESS_EVAL_AGY_SKIP_PERMISSIONS === '1' ? ['--dangerously-skip-permissions'] : [];
  const geminiDir = path.join(home, '.gemini');
  const creds = path.join(geminiDir, 'oauth_creds.json');
  const srcCreds = path.join(realHome, '.gemini', 'oauth_creds.json');
  const linkedGeminiDir = () => fs.lstatSync(geminiDir, { throwIfNoEntry: false })?.isSymbolicLink();
  if (linkedGeminiDir()) throw new Error('agy evaluation home has a linked .gemini directory.');
  if (fs.lstatSync(creds, { throwIfNoEntry: false })) throw new Error('agy evaluation home already contains a login file.');

  let loginDir;
  if (fs.existsSync(srcCreds)) {
    fs.mkdirSync(geminiDir, { recursive: true });
    loginDir = fs.lstatSync(geminiDir);
    if (!loginDir.isDirectory()) throw new Error('agy evaluation home must have a regular .gemini directory.');
    fs.copyFileSync(srcCreds, creds, fs.constants.COPYFILE_EXCL);
  }
  let res;
  try {
    // -p=<prompt> at the end avoids agy treating the next flag as the prompt value.
    res = spawnSync('agy', ['--output-format', 'stream-json', '--mode', 'auto', ...skip, ...pin, `-p=${prompt}`], {
      cwd: project,
      env: prepareEnv(home, cliEnv),
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
    });
  } finally {
    // The login copy must not outlive the run: the temp folder is kept for inspection.
    if (loginDir) {
      const currentDir = fs.lstatSync(geminiDir, { throwIfNoEntry: false });
      if (!currentDir?.isDirectory() || currentDir.dev !== loginDir.dev || currentDir.ino !== loginDir.ino
        || path.relative(home, fs.realpathSync(home))) {
        throw new Error(`agy evaluation cannot clean up after its login directory changed. A login copy may remain: delete ${creds} (or wherever ${geminiDir} now points) by hand.`);
      }
      fs.rmSync(creds, { force: true });
    }
  }
  const transcript = res.stdout || '';
  const { resultEvent, denials: streamDenials } = parseOutput(transcript);
  const r = resultEvent && resultEvent.result;
  const hasResponse = !!(r && typeof r.response === 'string' && r.response.trim());
  const ok = res.status === 0 && !res.error && hasResponse && r.status === 'SUCCESS';
  const guardDenials = readGuardDenials(home, started);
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
