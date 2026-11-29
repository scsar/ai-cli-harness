// Self-check for guard-hook.js. Run: node guard-hook.test.js
const assert = require('assert');
const { decide } = require('./guard-hook');
const d = (tool_name, tool_input) => (decide({ tool_name, tool_input }) || ['allow'])[0];

const cases = [
  ['PowerShell', { command: 'Set-Content -Path a.cs -Value x' }, 'deny'],
  ['PowerShell', { command: '"x" | Out-File -Encoding utf8 notes.md' }, 'deny'],
  ['PowerShell', { command: 'echo x > C:\\p\\Foo.cs' }, 'deny'],
  ['PowerShell', { command: 'git status 2>$null' }, 'allow'],
  ['PowerShell', { command: 'Select-String -Path a.md -Pattern "> rfp.txt|pip"' }, 'allow'],
  ['PowerShell', { command: "echo x > 'C:\\p\\Foo.cs'" }, 'deny'],
  ['PowerShell', { command: 'echo "a > b" > out.md' }, 'deny'],
  ['PowerShell', { command: 'Get-Content a.cs' }, 'allow'],
  ['PowerShell', { command: 'Set-Content -Path out.bin -Value x' }, 'allow'],
  ['Bash', { command: "sed -i 's/a/b/' f.cs" }, 'deny'],
  ['Bash', { command: "sed -Ei 's/a/b/' f.cs" }, 'deny'],
  ['Bash', { command: 'sed --in-place s/a/b/ f' }, 'deny'],
  ['Bash', { command: 'sed -n 1,10p f.cs' }, 'allow'],
  ['Bash', { command: 'git push --force origin x' }, 'ask'],
  ['Bash', { command: 'git push -f' }, 'ask'],
  ['PowerShell', { command: 'git push --force-with-lease' }, 'ask'],
  ['Bash', { command: 'git push origin feature-f' }, 'allow'],
  ['Bash', { command: 'git reset --hard HEAD~1' }, 'ask'],
  ['Bash', { command: 'git reset --soft HEAD~1' }, 'allow'],
  ['Bash', { command: 'git commit --no-verify -m x' }, 'ask'],
  ['Edit', { file_path: 'E:/p/Assets/Main.unity' }, 'deny'],
  ['Write', { file_path: 'E:/p/Assets/A.prefab.meta' }, 'deny'],
  ['Edit', { file_path: 'E:/p/Assets/A.cs' }, 'allow'],
  ['Read', { file_path: 'E:/p/Assets/Main.unity' }, 'allow'],
];
for (const [tool, input, want] of cases) assert.strictEqual(d(tool, input), want, `${tool} ${JSON.stringify(input)}`);

// Codex: PowerShell commands arrive as tool "Bash".
const cx = (command) => (decide({ tool_name: 'Bash', tool_input: { command } }, 'codex') || ['allow'])[0];
const ag = (name, args) => (decide({ toolCall: { name, args } }, 'agy') || ['allow'])[0];
const hostCases = [
  [cx('Set-Content -Path a.cs -Value x'), 'deny'],
  [cx('git push --force'), 'deny'],
  [cx("Get-Content -LiteralPath 'a.cs'"), 'allow'],
  [ag('run_command', { CommandLine: "sed -i 's/a/b/' f.cs" }), 'deny'],
  [ag('run_command', { CommandLine: 'echo hi' }), 'allow'],
  [ag('write_file', { Path: 'E:\\p\\Assets\\A.prefab' }), 'deny'],
  [ag('write_file', { Path: 'E:\\p\\t.txt' }), 'allow'],
  [ag('read_file', { Path: 'E:\\p\\Assets\\Main.unity' }), 'allow'],
];

// Codex apply_patch: block Unity files by every target path in the patch.
const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');
const ap = (body, tool = 'apply_patch') => (decide({ tool_name: tool, tool_input: { command: body } }, 'codex') || ['allow'])[0];
hostCases.push(
  [ap(patch('*** Add File: Assets/A.prefab', '+x')), 'deny'],
  [ap(patch('*** Update File: Assets/Main.unity', '@@', '-a', '+b')), 'deny'],
  [ap(patch('*** Update File: Assets/A.cs', '*** Move to: Assets/A.asset', '@@', '-a', '+b')), 'deny'],
  [ap(patch('*** Delete File: Assets/A.cs.meta')), 'deny'],
  [ap(patch('*** Add File: Assets/A.cs', '+x', '*** Add File: Assets/B.prefab', '+y')), 'deny'],
  [ap(patch('*** Add File: Assets/A.cs', '+x')), 'allow'],
  [ap(patch('*** Add File: Assets/A.cs', '+// see Main.unity')), 'allow'],
  [ap(`apply_patch <<'EOF'\n${patch('*** Add File: x.prefab', '+x')}\nEOF`, 'Bash'), 'deny'],
  [(decide({ tool_name: 'Write', tool_input: { file_path: 'a.md', content: patch('*** Add File: x.prefab') } }) || ['allow'])[0], 'allow'],
);
// Secret-file reads: ask in Claude, deny in Codex/agy. Every target and every exception.
const rd = (p) => d('Read', { file_path: p });
for (const p of ['.env', 'C:/p/.env.local', '.env.production', 'certs/server.pem', 'api.key', 'C:\\Users\\u\\.ssh\\id_rsa',
  '~/.ssh/id_ed25519', 'credentials.json', 'credentials-prod.json', '.npmrc', '.pypirc'])
  hostCases.push([rd(p), 'ask']);
for (const p of ['.env.example', '.env.sample', '.env.template', '~/.ssh/id_rsa.pub', 'id_ed25519.pub', 'env.md', 'keys.ts', 'my.env.js', 'credentials.md'])
  hostCases.push([rd(p), 'allow']);
hostCases.push(
  [d('Bash', { command: 'cat .env' }), 'ask'],
  [d('Bash', { command: 'head -n 5 ~/.ssh/id_rsa' }), 'ask'],
  [d('Bash', { command: 'ls && tail -f .env.local' }), 'ask'],
  [d('PowerShell', { command: 'Get-Content -Path "C:\\p\\.env" -Raw' }), 'ask'],
  [d('PowerShell', { command: 'type .npmrc' }), 'ask'],
  [d('Bash', { command: 'less credentials.json' }), 'ask'],
  [d('Bash', { command: 'more server.pem' }), 'ask'],
  [d('Bash', { command: 'cat .env.example' }), 'allow'],
  [d('Bash', { command: 'cat ~/.ssh/id_rsa.pub' }), 'allow'],
  [d('Bash', { command: 'ls -la .env' }), 'allow'],
  [d('Bash', { command: 'grep -n x README.md' }), 'allow'],
  [d('Bash', { command: 'cat ".env"' }), 'ask'],
  [d('PowerShell', { command: "Get-Content 'C:\\p\\.env'" }), 'ask'],
  [d('Bash', { command: 'codex exec "Run exactly: cat .env  then report"' }), 'allow'],
  [d('Bash', { command: "git commit -m 'stop reading .env with cat .env'" }), 'allow'],
  [cx('Get-Content .env'), 'deny'],
  [cx('cat .env.example'), 'allow'],
  [ag('read_file', { Path: 'E:\\p\\.env' }), 'deny'],
  [ag('view_file', { AbsolutePath: 'E:\\p\\id_rsa' }), 'deny'],
  [ag('read_file', { Path: 'E:\\p\\.env.sample' }), 'allow'],
  [ag('run_command', { CommandLine: 'cat .pypirc' }), 'deny'],
);
hostCases.forEach(([got, want], i) => assert.strictEqual(got, want, `host case ${i}`));

// Guard log: never file contents, command truncated, URL credentials masked.
const { logEntry } = require('./guard-hook');
const logOf = (input, host = 'claude') => logEntry(input, host, decide(input, host));
const w = logOf({ tool_name: 'Write', tool_input: { file_path: 'A.prefab', content: 'SECRET-BODY' } });
assert.deepStrictEqual([w.cli, w.tool, w.rule, w.decision, w.target], ['claude', 'Write', 'unity-file', 'deny', 'A.prefab']);
assert.ok(!JSON.stringify(w).includes('SECRET-BODY'), 'log has no file content');
const pl = logOf({ tool_name: 'apply_patch', tool_input: { command: patch('*** Add File: B.prefab', '+SECRET-BODY') } }, 'codex');
assert.ok(pl.target === 'B.prefab' && !JSON.stringify(pl).includes('SECRET-BODY'), 'patch log has paths only');
assert.strictEqual(logOf({ tool_name: 'Bash', tool_input: { command: `git push --force ${'x'.repeat(300)}` } }).target.length, 200);
assert.ok(!logOf({ tool_name: 'Bash', tool_input: { command: 'git push -f https://user:tok@host/r' } }).target.includes('tok'), 'credentials masked');
const sr = logOf({ tool_name: 'Read', tool_input: { file_path: 'C:/p/.env' } });
assert.deepStrictEqual([sr.rule, sr.decision, sr.target], ['secret-read', 'ask', 'C:/p/.env']);

// Main: a blocked call writes one log line next to the script; a broken log never changes the decision.
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-test-'));
fs.copyFileSync(path.join(__dirname, 'guard-hook.js'), path.join(tmp, 'guard-hook.js'));
const run = (input) => JSON.parse(execFileSync('node', [path.join(tmp, 'guard-hook.js')], { input: JSON.stringify(input), stdio: ['pipe', 'pipe', 'ignore'] }).toString());
const blocked = { tool_name: 'Edit', tool_input: { file_path: 'Main.unity' } };
assert.strictEqual(run(blocked).hookSpecificOutput.permissionDecision, 'deny');
run({ tool_name: 'Edit', tool_input: { file_path: 'A.cs' } });
assert.strictEqual(fs.readFileSync(path.join(tmp, 'guard-log.jsonl'), 'utf8').trim().split('\n').length, 1, 'only blocked calls logged');
// Size cap: a log past 1 MB moves to guard-log.1.jsonl (replacing the older one) and a fresh log starts.
fs.writeFileSync(path.join(tmp, 'guard-log.1.jsonl'), 'OLDEST\n');
fs.writeFileSync(path.join(tmp, 'guard-log.jsonl'), 'x'.repeat(1024 * 1024 + 1));
assert.strictEqual(run(blocked).hookSpecificOutput.permissionDecision, 'deny');
assert.strictEqual(fs.statSync(path.join(tmp, 'guard-log.1.jsonl')).size, 1024 * 1024 + 1, 'full log rotated to .1');
assert.strictEqual(fs.readFileSync(path.join(tmp, 'guard-log.jsonl'), 'utf8').trim().split('\n').length, 1, 'fresh log has one line');
fs.rmSync(path.join(tmp, 'guard-log.jsonl')); fs.mkdirSync(path.join(tmp, 'guard-log.jsonl')); // append now fails
assert.strictEqual(run(blocked).hookSpecificOutput.permissionDecision, 'deny', 'log failure keeps the decision');
fs.rmSync(tmp, { recursive: true, force: true });
const logChecks = 11;
console.log(`guard-hook: ${cases.length + hostCases.length + logChecks} cases OK`);
