// Self-test for tools/check-model-drift.js. Run: node tests/model-drift.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { auditTranscript } = require('../tools/check-model-drift');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-drift-test-'));
const write = (name, lines, bom = false) => {
  const file = path.join(dir, name);
  const body = (bom ? '\uFEFF' : '') + lines.map(l => typeof l === 'string' ? l : JSON.stringify(l)).join('\r\n') + '\r\n';
  fs.writeFileSync(file, body, 'utf8');
  return file;
};
const runCli = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'check-model-drift.js'), ...args], { encoding: 'utf8' });

try {
  // 1. Single model (nested Claude shape) + BOM + duplicate message.id streaming chunks + sidechain + synthetic
  const clean = write('clean.jsonl', [
    { type: 'system', subtype: 'init' },
    { type: 'assistant', message: { id: 'm1', model: 'claude-sonnet-4-6' }, timestamp: '2026-12-11T01:00:00Z' },
    { type: 'assistant', message: { id: 'm1', model: 'claude-sonnet-4-6' }, timestamp: '2026-12-11T01:00:01Z' },
    { type: 'assistant', isSidechain: true, message: { id: 'sub1', model: 'claude-haiku-4-5' } },
    { type: 'assistant', message: { id: 'syn1', model: '<synthetic>' } },
    { type: 'assistant', isApiErrorMessage: true, message: { id: 'err1', model: 'fallback-model' } },
    { type: 'assistant', message: { id: 'm2', model: 'claude-sonnet-4-6' }, timestamp: '2026-12-11T01:01:00Z' },
  ], true);
  const r1 = auditTranscript(clean, { expect: 'claude-sonnet-4-6' });
  assert.strictEqual(r1.status, 'ok');
  assert.strictEqual(r1.exitCode, 0);
  assert.strictEqual(r1.turns, 2, 'duplicate message.id chunks collapsed; sidechain/synthetic/error skipped');
  const cliOk = runCli('--transcript', clean, '--expect', 'claude-sonnet-4-6');
  assert.strictEqual(cliOk.status, 0);
  assert.match(cliOk.stdout, /model-drift: OK \(claude-sonnet-4-6, 2 turns\)/);

  // 2. --expect mismatch -> exit 1
  const rMismatch = auditTranscript(clean, { expect: 'claude-opus-4-6' });
  assert.strictEqual(rMismatch.status, 'mismatch');
  assert.strictEqual(rMismatch.exitCode, 1);
  assert.strictEqual(runCli('--transcript', clean, '--expect', 'claude-opus-4-6').status, 1);

  // 3. Mid-session drift (flat shape too) -> exit 1
  const drift = write('drift.jsonl', [
    { role: 'assistant', model: 'claude-opus-4-6', timestamp: '2026-12-11T01:00:00Z' },
    { role: 'assistant', model: 'claude-sonnet-4-6', timestamp: '2026-12-11T01:05:00Z' },
    { role: 'assistant', model: 'claude-sonnet-4-6', timestamp: '2026-12-11T01:06:00Z' },
  ]);
  const rDrift = auditTranscript(drift);
  assert.strictEqual(rDrift.status, 'drift');
  assert.strictEqual(rDrift.exitCode, 1);
  assert.strictEqual(rDrift.transitions.length, 1);
  assert.deepStrictEqual(rDrift.transitions[0], { turn: 2, from: 'claude-opus-4-6', to: 'claude-sonnet-4-6', timestamp: '2026-12-11T01:05:00Z' });
  const cliDrift = runCli('--transcript', drift, '--json');
  assert.strictEqual(cliDrift.status, 1);
  assert.strictEqual(JSON.parse(cliDrift.stdout).status, 'drift');

  // 4. Unsupported format (codex exec --json / agy stream without per-turn model) -> exit 2 even with --expect
  const codex = write('codex.jsonl', [
    { type: 'item.completed', item: { type: 'agent_message', text: 'hi' } },
    { type: 'turn.completed' },
  ]);
  const rCodex = auditTranscript(codex, { expect: 'gpt-5' });
  assert.strictEqual(rCodex.status, 'unknown');
  assert.strictEqual(rCodex.exitCode, 2);
  assert.strictEqual(runCli('--transcript', codex, '--expect', 'gpt-5').status, 2);

  // 5. Mixed valid + malformed JSONL -> fail-closed exit 2; --flag=value and bad CLI flags
  const mixed = write('mixed.jsonl', [
    { role: 'assistant', model: 'claude-sonnet-4-6' },
    '{truncated-json',
  ]);
  assert.strictEqual(auditTranscript(mixed).exitCode, 2, 'mixed valid + malformed fails closed');
  assert.strictEqual(runCli(`--transcript=${clean}`, `--expect=claude-sonnet-4-6`).status, 0, '--flag=value works');
  assert.strictEqual(runCli('--transcript', clean, '--expected', 'claude-opus-4-6').status, 2, 'unknown flag exits 2');
  assert.strictEqual(runCli('--transcript', clean, '--expect', '--json').status, 2, 'missing --expect value exits 2');

  // 6. Empty, malformed, missing file, missing flag -> exit 2
  const empty = write('empty.jsonl', ['']);
  const broken = write('broken.jsonl', ['not-json', '{bad']);
  assert.strictEqual(auditTranscript(empty).exitCode, 2);
  assert.strictEqual(auditTranscript(broken).exitCode, 2);
  assert.strictEqual(auditTranscript(path.join(dir, 'nope.jsonl')).exitCode, 2);
  assert.strictEqual(runCli().status, 2);

  console.log('model-drift: 14 cases OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
