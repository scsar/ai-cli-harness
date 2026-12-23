// tools/merge-config.js on temp files:
// "-AgyDefaults" fills missing agy settings only; values the user already set stay as they are.
// A reinstall from another folder repoints our hooks; uninstall keeps a user hook with a similar name.
// Run: node tests/merge-config.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-config-'));
const file = path.join(dir, 'settings.json');
const run = (...a) => execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'merge-config.js'), ...a], { encoding: 'utf8' });
const merge = (...a) => run('agy-defaults', file, ...a);
const json = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const script = (op, root) => `${root}/${op === 'guard-hook' ? 'guard-hook.js' : 'harness-reminder.js'}`;
try {
  const mine = { toolPermission: 'ask', agentMode: 'plan', permissions: { deny: ['mcp(x/y)'] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  assert.match(merge('--dry-run'), /^would change:/);
  assert.deepStrictEqual(json(), mine, '--dry-run writes nothing');
  merge();
  const after = json();
  for (const [k, v] of Object.entries(mine)) assert.deepStrictEqual(after[k], v, `kept ${k}`);
  assert.deepStrictEqual({ enableTerminalSandbox: after.enableTerminalSandbox, artifactReviewPolicy: after.artifactReviewPolicy, notifications: after.notifications },
    { enableTerminalSandbox: true, artifactReviewPolicy: 'always-proceed', notifications: true }, 'missing keys filled');
  assert.match(merge(), /^unchanged:/, 'second run changes nothing');

  // Installed from C:/old, then reinstalled from C:/new: every hook points at the new path.
  // A user's look-alike hook already there is neither taken for ours nor rewritten.
  const lookAlike = { matcher: 'Edit', hooks: [{ type: 'command', command: 'node C:/me/my-guard-hook.js' }] };
  const lookAlikeReminder = { hooks: [{ type: 'command', command: 'node C:/me/my-harness-reminder.js' }] };
  fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [lookAlike], UserPromptSubmit: [lookAlikeReminder] } }));
  const ops = ['prompt-hook', 'compact-hook', 'guard-hook'];
  for (const op of ops) run(op, file, script(op, 'C:/old'), 'claude');
  for (const op of ops) assert.match(run(op, file, script(op, 'C:/new'), 'claude'), /^changed:.*path updated/, `${op} repointed`);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(!text.includes('C:/old') && text.includes('node \\"C:/new/harness-reminder.js\\" claude compact'), 'no old path left, compact suffix kept');
  assert.match(run('guard-hook', file, script('guard-hook', 'C:/new'), 'claude'), /^unchanged:/, 'same path again changes nothing');
  assert.match(json().hooks.PreToolUse[0].matcher, /\|NotebookEdit$/, 'guard matcher includes NotebookEdit');
  assert.deepStrictEqual(json().hooks.PreToolUse[1], lookAlike, 'user look-alike hook untouched by install');
  assert.deepStrictEqual(json().hooks.UserPromptSubmit[0], lookAlikeReminder, 'user look-alike reminder untouched by install');

  const agy = path.join(dir, 'hooks.json');
  run('agy-guard', agy, 'C:/old/guard-hook.js', 'agy');
  assert.match(run('agy-guard', agy, 'C:/new/guard-hook.js', 'agy'), /path updated/, 'agy guard repointed');

  // Uninstall: ours go, the user's look-alike stays.
  run('remove-hooks', file);
  assert.deepStrictEqual(json().hooks, { PreToolUse: [lookAlike], UserPromptSubmit: [lookAlikeReminder] }, 'only the look-alike user hooks remain');

  // The strict record may carry a BOM (edited by hand or re-saved); remove-strict must still read it.
  const record = path.join(dir, 'harness-strict.json');
  fs.writeFileSync(file, JSON.stringify({ permissions: { deny: ['Read(//**/.env)', 'Bash(mine)'] } }));
  fs.writeFileSync(record, '\uFEFF' + JSON.stringify({ added: ['Read(//**/.env)'] }));
  run('remove-strict', file, record);
  assert.deepStrictEqual(json().permissions.deny, ['Bash(mine)'], 'remove-strict reads a BOM record');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('merge-config: OK');
