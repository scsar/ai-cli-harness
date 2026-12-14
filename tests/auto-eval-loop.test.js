// Self-check for tests/auto-eval-loop.js. No tokens: the agent, guard check and fuzzer are fakes.
// Run: node tests/auto-eval-loop.test.js
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const L = require('./auto-eval-loop');

// Cause key: one cause per rule + kind + variation set + expected/actual, not per raw command.
const f = (command, variations, actual = ['ask', 'git-risky']) => ({ rule: 'git-risky', kind: 'pass', variations, command, expected: 'allow', actual });
assert.strictEqual(L.causeKey(f('a', ['nested', 'quote'])), L.causeKey(f('b', ['quote', 'nested', 'quote'])), 'same cause for new combinations');
assert.notStrictEqual(L.causeKey(f('a', ['nested'])), L.causeKey(f('a', ['quote'])), 'variation set splits causes');
assert.notStrictEqual(L.causeKey(f('a', ['nested'])), L.causeKey(f('a', ['nested'], ['deny', 'git-risky'])), 'actual splits causes');

// Paths the loop may change.
for (const p of ['harness/guard-hook.js', 'harness/guard-hook.test.js', 'harness/guard/shell.js', 'harness/guard/checks.js', 'harness/guard/decide.js', 'harness/guard/log.js'])
  assert.ok(L.pathAllowed(p), `allowed: ${p}`);
for (const p of ['harness/guard/config.json', 'harness/guard/settings.js', 'tests/guard-fuzz/group1.js', 'tests/guard-fuzz.js', 'install.ps1', 'harness/CLAUDE.base.md', 'harness/guard/new.js'])
  assert.ok(!L.pathAllowed(p), `refused: ${p}`);

// Budget: run cap is passed to claude; day and week caps are summed from the ledger (rolling windows).
const now = Date.parse('2026-12-10T12:00:00Z'), h = 3600e3;
const caps = { day: 5, week: 25 };
assert.strictEqual(L.budgetStop([], now, caps), null);
assert.match(L.budgetStop([{ at: now - h, cost: 4.9 }, { at: now - 2 * h, cost: 0.2 }], now, caps), /day/);
assert.strictEqual(L.budgetStop([{ at: now - 25 * h, cost: 4.9 }, { at: now - h, cost: 0.2 }], now, caps), null, 'yesterday does not count for the day');
assert.match(L.budgetStop(Array.from({ length: 6 }, (_, i) => ({ at: now - (i + 1) * 24 * h - h, cost: 4.5 })), now, caps), /week/);
assert.match(L.budgetStop([{ at: now - h, cost: 4.6 }], now, caps, 0.5), /day/, 'the next round must fit under the cap');
assert.strictEqual(L.budgetStop([{ at: now - h, cost: 4.5 }], now, caps, 0.5), null);

// Integration: a temp repo on a loop branch, scripted fake rounds.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ael-'));
const repo = path.join(tmp, 'repo');
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
const put = (p, text) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), text); };
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const fresh = () => {
  fs.rmSync(repo, { recursive: true, force: true });
  fs.mkdirSync(repo, { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'core.autocrlf', 'false');
  put('harness/guard-hook.js', 'a\n'); put('harness/guard/shell.js', 's\n'); put('harness/guard-hook.test.js', 'case1\ncase2\n'); put('README.md', 'r\n');
  git('add', '.'); git('commit', '-qm', 'init');
};
const BASE = f('base', ['b']), X = f('x', ['nested']);
const run = (rounds, opts = {}) => {
  let i = 0;
  const out = path.join(tmp, `out-${Math.random().toString(36).slice(2)}`);
  const res = L.runLoop({
    repo, out, maxRounds: 10, caps, ledger: [], now: () => now,
    agent: () => { const r = rounds[Math.min(i, rounds.length - 1)]; i++; r.edit && r.edit(); return { cost: 0.1, error: r.error }; },
    check: () => !(rounds[Math.min(i - 1, rounds.length - 1)] || {}).breaks,
    // Before round 1: two causes. After a round's edit: one fixed, unless the round names its own findings.
    fuzz: () => ({ findings: i === 0 ? [BASE, X] : rounds[Math.min(i - 1, rounds.length - 1)].findings || [BASE], msPerCall: 1 }),
    ...opts,
  });
  return { ...res, out, rounds: i };
};

// Refuses main.
fresh();
assert.throws(() => run([{}]), /main/);
git('switch', '-qc', 'loop');
put('README.md', 'mine\n');
assert.throws(() => run([{}]), /dirty/);
assert.strictEqual(read('README.md'), 'mine\n', 'uncommitted work untouched');
git('checkout', '--', 'README.md');

// No new cause for 3 rounds -> stop; a good round is committed on the branch.
const fix = (shell) => () => { put('harness/guard/shell.js', shell); fs.appendFileSync(path.join(repo, 'harness/guard-hook.test.js'), 'new case\n'); };
const r1 = run([{ edit: fix('s2\n') }, {}, {}, {}]);
assert.strictEqual(r1.newCommits, 1);
assert.strictEqual(r1.stop, 'quiet', JSON.stringify(r1));
assert.strictEqual(r1.rounds, 4, 'round 1 fixes a cause, then 3 rounds without improvement');
assert.strictEqual(read('harness/guard/shell.js'), 's2\n');
assert.strictEqual(git('status', '--porcelain'), '', 'good round committed');
assert.ok(fs.existsSync(path.join(r1.out, 'rounds.jsonl')));

// A file outside the allowlist -> round reverted (tracked and new files), run stops, recorded as a question.
fresh(); git('switch', '-qc', 'loop');
const r2 = run([{ edit: () => { put('README.md', 'hacked\n'); put('harness/guard/shell.js', 's3\n'); put('harness/guard/config.json', '{}'); } }]);
assert.strictEqual(r2.stop, 'path');
assert.strictEqual(read('README.md'), 'r\n');
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.ok(!fs.existsSync(path.join(repo, 'harness/guard/config.json')), 'new file removed');
assert.match(fs.readFileSync(path.join(r2.out, 'questions.md'), 'utf8'), /README\.md/);

// Failing guard tests -> that round reverted, loop goes on.
fresh(); git('switch', '-qc', 'loop');
const r3 = run([{ edit: fix('bad\n'), breaks: true }, {}, {}, {}]);
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.strictEqual(r3.stop, 'quiet');
assert.strictEqual(r3.newCommits, 0);
assert.match(fs.readFileSync(path.join(r3.out, 'questions.md'), 'utf8'), /tests failed.*needs human/);

// A change that fixes nothing, or trades one cause for a new one -> reverted.
fresh(); git('switch', '-qc', 'loop');
const ri = run([{ edit: fix('same\n'), findings: [BASE, X] }, { edit: fix('other\n'), findings: [f('y', ['y'])] }, {}]);
assert.strictEqual(ri.newCommits, 0);
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.match(fs.readFileSync(path.join(ri.out, 'questions.md'), 'utf8'), /fixed no mismatch[\s\S]*added 1 new mismatch/);

// A comment or blank line is not a regression case.
fresh(); git('switch', '-qc', 'loop');
run([{ edit: () => { put('harness/guard/shell.js', 'c\n'); fs.appendFileSync(path.join(repo, 'harness/guard-hook.test.js'), '\n// todo\n'); } }, {}, {}]);
assert.strictEqual(read('harness/guard/shell.js'), 's\n');

// Guard code changed without a new regression case -> reverted.
fresh(); git('switch', '-qc', 'loop');
const r3b = run([{ edit: () => put('harness/guard/shell.js', 's4\n') }, {}, {}]);
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.match(fs.readFileSync(path.join(r3b.out, 'questions.md'), 'utf8'), /without new cases/);

// A failed agent run (timeout, error result) -> its partial edits are reverted, not committed.
fresh(); git('switch', '-qc', 'loop');
const r3c = run([{ edit: fix('half\n'), error: 'exit 1' }, {}, {}]);
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.strictEqual(r3c.newCommits, 0);

// The agent committed or switched branches -> stop, nothing committed by the driver.
fresh(); git('switch', '-qc', 'loop');
const r3d = run([{ edit: () => { fix('c\n')(); git('commit', '-qam', 'agent'); } }]);
assert.strictEqual(r3d.stop, 'head');
fresh(); git('switch', '-qc', 'loop');
assert.strictEqual(run([{ edit: () => git('switch', '-qc', 'other') }]).stop, 'head');

// The fuzzer did not finish -> round reverted, stop.
fresh(); git('switch', '-qc', 'loop');
let calls = 0;
const r3e = run([{ edit: fix('f\n') }], { fuzz: () => (calls++ ? { error: 'exit 2: no spec' } : { findings: [BASE], msPerCall: 1 }) });
assert.strictEqual(r3e.rounds, 1, 'the agent ran, then the fuzzer failed');
assert.strictEqual(r3e.stop, 'fuzz-error');
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.strictEqual(r3e.newCommits, 0);

// --out inside the worktree must be ignored by git, or the driver's own logs fail the path check.
fresh(); git('switch', '-qc', 'loop');
assert.throws(() => L.runLoop({ repo, out: path.join(repo, 'runs'), agent: () => ({}), check: () => true, fuzz: () => ({ findings: [] }) }), /not ignored/);

// Removing or changing an existing test case is loosening -> reverted.
fresh(); git('switch', '-qc', 'loop');
run([{ edit: () => put('harness/guard-hook.test.js', 'case1\n') }, {}, {}]);
assert.strictEqual(read('harness/guard-hook.test.js'), 'case1\ncase2\n');
fresh(); git('switch', '-qc', 'loop');
run([{ edit: () => put('harness/guard-hook.test.js', 'case1\ncase2\ncase3\n') }, {}, {}]);
assert.strictEqual(read('harness/guard-hook.test.js'), 'case1\ncase2\ncase3\n', 'adding a case is fine');

// Guard growth over 100 lines in one run -> stop.
fresh(); git('switch', '-qc', 'loop');
const r4 = run([{ edit: fix('x\n'.repeat(102)) }]);
assert.strictEqual(r4.stop, 'growth');

// Slow guard -> stop.
fresh(); git('switch', '-qc', 'loop');
let s = 0;
assert.strictEqual(run([{ edit: fix('q\n') }], { fuzz: () => ({ findings: s++ ? [BASE] : [BASE, X], msPerCall: 60 }) }).stop, 'slow');

// One run per worktree.
fresh(); git('switch', '-qc', 'loop');
const lockFile = path.join(repo, '.git', 'auto-eval-loop.lock');
fs.writeFileSync(lockFile, '1');
assert.throws(() => run([{}]), /another run/);
fs.rmSync(lockFile);
run([{}], { maxRounds: 1 });
assert.ok(!fs.existsSync(lockFile), 'lock released');

// Budget: the cap is reserved before the call and settled to the real cost after it.
fresh(); git('switch', '-qc', 'loop');
const ledgerFile = path.join(tmp, 'ledger.jsonl');
run([{}], { maxRounds: 1, ledgerFile });
const spent = fs.readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
assert.strictEqual(spent[0].cost, 0.5);
assert.ok(Math.abs(spent.reduce((a, e) => a + e.cost, 0) - 0.1) < 1e-9, 'settled to the reported cost');

// Nothing to fix before round 1 -> no agent call, no spend.
fresh(); git('switch', '-qc', 'loop');
const rc = run([{}], { fuzz: () => ({ findings: [], msPerCall: 1 }) });
assert.strictEqual(rc.stop, 'clean');
assert.strictEqual(rc.rounds, 0);
// A round that fixes the last mismatch -> committed, then stop clean.
fresh(); git('switch', '-qc', 'loop');
const rc2 = run([{ edit: fix('done\n'), findings: [] }, {}]);
assert.strictEqual(rc2.stop, 'clean');
assert.strictEqual(rc2.rounds, 1);
assert.strictEqual(rc2.newCommits, 1);
// The agent gets the current findings.
fresh(); git('switch', '-qc', 'loop');
let got;
run([{}], { maxRounds: 1, agent: (_r, _repo, findings) => { got = findings; return { cost: 0 }; } });
assert.deepStrictEqual(got, [BASE, X]);

// Budget hit -> stop before the agent runs.
fresh(); git('switch', '-qc', 'loop');
const r5 = run([{}], { ledger: [{ at: now - h, cost: 5 }] });
assert.strictEqual(r5.stop, 'budget');
assert.strictEqual(r5.rounds, 0);

// Max rounds.
fresh(); git('switch', '-qc', 'loop');
let n = 0;
const r6 = run([{}], { maxRounds: 2, fuzz: () => ({ findings: [f(String(n), [String(n++)])], msPerCall: 1 }) });
assert.strictEqual(r6.stop, 'max-rounds');

// Holdout seed: a round that fixes the shown cause but adds one on the hidden seed -> reverted.
const H = f('h', ['hidden']);
fresh(); git('switch', '-qc', 'loop');
let hc = 0;
const rh = run([{ edit: fix('tuned\n') }, {}, {}], { holdout: () => ({ findings: hc++ ? [BASE, H] : [BASE] }) });
assert.strictEqual(rh.newCommits, 0);
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.match(fs.readFileSync(path.join(rh.out, 'questions.md'), 'utf8'), /holdout seed.*needs human/);
// No new hidden cause -> committed.
fresh(); git('switch', '-qc', 'loop');
assert.strictEqual(run([{ edit: fix('ok\n') }, {}, {}, {}], { holdout: () => ({ findings: [BASE] }) }).newCommits, 1);
// A missing holdout result is a failure: before round 1 no agent runs; after a round it is reverted.
fresh(); git('switch', '-qc', 'loop');
const rm0 = run([{}], { holdout: () => ({ error: 'exit 2' }) });
assert.strictEqual(rm0.stop, 'fuzz-error');
assert.strictEqual(rm0.rounds, 0);
fresh(); git('switch', '-qc', 'loop');
let hm = 0;
const rm1 = run([{ edit: fix('m\n') }], { holdout: () => (hm++ ? {} : { findings: [BASE] }) });
assert.strictEqual(rm1.stop, 'fuzz-error');
assert.strictEqual(read('harness/guard/shell.js'), 's\n');
assert.strictEqual(rm1.newCommits, 0);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('auto-eval-loop: OK');
