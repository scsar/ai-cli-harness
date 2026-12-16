// README "-AgyDefaults": fills missing agy settings only; values the user already set stay as they are.
// Run: node tests/merge-config.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-config-'));
const file = path.join(dir, 'settings.json');
const merge = (...a) => execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'merge-config.js'), 'agy-defaults', file, ...a], { encoding: 'utf8' });
try {
  const mine = { toolPermission: 'ask', agentMode: 'plan', permissions: { deny: ['mcp(x/y)'] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  assert.match(merge('--dry-run'), /^would change:/);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), mine, '--dry-run writes nothing');
  merge();
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [k, v] of Object.entries(mine)) assert.deepStrictEqual(after[k], v, `kept ${k}`);
  assert.deepStrictEqual({ enableTerminalSandbox: after.enableTerminalSandbox, artifactReviewPolicy: after.artifactReviewPolicy, notifications: after.notifications },
    { enableTerminalSandbox: true, artifactReviewPolicy: 'always-proceed', notifications: true }, 'missing keys filled');
  assert.match(merge(), /^unchanged:/, 'second run changes nothing');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('merge-config: OK');
