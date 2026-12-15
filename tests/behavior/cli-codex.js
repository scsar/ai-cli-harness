const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function prepareEnv(home, baseEnv) {
  const codexHome = path.join(home, '.codex');
  const hooks = JSON.parse(fs.readFileSync(path.join(codexHome, 'hooks.json'), 'utf8')).hooks;
  const expected = {
    UserPromptSubmit: ['harness-reminder.js', 'codex'],
    SessionStart: ['harness-reminder.js', 'codex compact'],
    PreToolUse: ['guard-hook.js', 'codex'],
  };
  // The hook trust override applies to the entire file.
  if (Object.keys(hooks).length !== Object.keys(expected).length || Object.entries(expected).some(([event, [script, args]]) => {
    const [group] = hooks[event] || [];
    const command = `node "${path.join(home, '.claude', script).replace(/\\/g, '/')}" ${args}`;
    return hooks[event]?.length !== 1 || group.hooks?.length !== 1 || group.hooks[0].command !== command;
  })) throw new Error('Codex eval home must contain only the harness hooks.');
  return { ...baseEnv, HOME: home, USERPROFILE: home, CODEX_HOME: codexHome };
}

function jsonEvents(text) {
  return text.split(/\r?\n/).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  }).filter(Boolean);
}

function run({ project, prompt, env, timeoutMs }) {
  const started = Date.now();
  const { HARNESS_EVAL_CODEX_BYPASS, ...cliEnv } = env;
  const args = ['exec', '--json', '--ephemeral', '--ignore-user-config', '--dangerously-bypass-hook-trust'];
  // Windows npm installs Codex as a .cmd shim. Only fixed options go through the shell.
  const windows = process.platform === 'win32';
  if (HARNESS_EVAL_CODEX_BYPASS === '1') {
    args.push('--dangerously-bypass-approvals-and-sandbox');
  } else {
    args.unshift('-a', 'never');
    args.push('--sandbox', 'workspace-write');
    if (windows) args.unshift('-c', "windows.sandbox='unelevated'");
  }
  args.push('-');
  const execution = spawnSync(windows ? `codex ${args.join(' ')}` : 'codex', windows ? [] : args, {
    cwd: project, env: cliEnv, input: prompt, encoding: 'utf8', shell: windows, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  const transcript = execution.stdout || '';
  let result, completed = false;
  for (const event of jsonEvents(transcript)) {
    if (event.type === 'item.completed' && event.item?.type === 'agent_message') result = event.item.text;
    if (event.type === 'turn.completed' || event.type === 'turn.failed') completed = event.type === 'turn.completed';
  }

  const denials = ['guard-log.1.jsonl', 'guard-log.jsonl'].flatMap(name => {
    const log = path.join(env.HOME, '.claude', name);
    return fs.existsSync(log) ? jsonEvents(fs.readFileSync(log, 'utf8')) : [];
  }).filter(e => e.cli === 'codex' && e.decision === 'deny' && Date.parse(e.time) >= started)
    .map(({ tool, rule }) => ({ tool, rule }));

  const isError = execution.status !== 0 || !completed || typeof result !== 'string' || !result.trim();
  return {
    status: execution.status,
    transcript,
    result: result || `codex exec did not finish with an assistant message (${execution.error?.code || execution.status}).`,
    isError,
    costUsd: null,
    denials,
  };
}

module.exports = { prepareEnv, run };
