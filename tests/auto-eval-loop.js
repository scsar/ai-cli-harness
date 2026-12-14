// Headless driver for the guard auto-eval loop (Track A): each round asks `claude -p` to fix one fuzzer
// cause on the loop branch; this script, not the prompt, enforces the limits after every round.
// Run (in a worktree on a loop branch, never main):
//   node tests/auto-eval-loop.js [--repo DIR] [--max-rounds 10] [--spec group1] [--out DIR] [--open-pr]
// Auth: the current claude login; HARNESS_EVAL_TOKEN or CLAUDE_CODE_OAUTH_TOKEN overrides it.
// Self-check: node tests/auto-eval-loop.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync, spawnSync } = require('child_process');

// Oracles (fuzz spec, rule config) stay out: changing them would loosen the check instead of fixing the guard.
const ALLOWED = ['harness/guard-hook.js', 'harness/guard-hook.test.js', 'harness/guard/shell.js', 'harness/guard/checks.js', 'harness/guard/decide.js', 'harness/guard/log.js'];
const TEST_FILE = 'harness/guard-hook.test.js';
const QUIET_ROUNDS = 3, MAX_GROWTH = 100, MAX_MS = 50, RUN_BUDGET = 0.5;
const CAPS = { day: 5, week: 25 };

const pathAllowed = (p) => ALLOWED.includes(p.replace(/\\/g, '/'));
// One cause per rule + kind + variation set + expected/actual: the same false positive in new combinations is not new.
const causeKey = (f) => JSON.stringify([f.rule, f.kind, [...new Set(f.variations || [])].sort(), f.expected, f.actual]);
// The next round may spend up to `next`, so it must fit under the cap before it starts.
const budgetStop = (ledger, now, caps, next = 0) => {
  const sum = (ms) => ledger.filter((e) => now - e.at < ms).reduce((s, e) => s + (e.cost || 0), 0);
  if (sum(24 * 3600e3) + next > caps.day) return `day cap $${caps.day}`;
  if (sum(7 * 24 * 3600e3) + next > caps.week) return `week cap $${caps.week}`;
  return null;
};
const readLedger = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const git = (repo, ...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
// Changed paths incl. untracked files; -z keeps paths with spaces intact. Renames list both sides.
const changes = (repo) => {
  const e = git(repo, 'status', '--porcelain=v1', '-z', '-uall').split('\0').filter(Boolean), out = [];
  for (let i = 0; i < e.length; i++) {
    out.push({ status: e[i].slice(0, 2), path: e[i].slice(3) });
    if (/[RC]/.test(e[i][0])) out.push({ status: 'D ', path: e[++i] });
  }
  return out;
};
const revert = (repo, changed) => {
  git(repo, 'restore', '--source=HEAD', '--staged', '--worktree', '--', '.');
  for (const c of changed) if (c.status === '??') fs.rmSync(path.join(repo, c.path), { force: true });
};
const guardLines = (repo) => [path.join(repo, 'harness/guard-hook.js'), ...fs.readdirSync(path.join(repo, 'harness/guard')).filter((n) => n.endsWith('.js')).map((n) => path.join(repo, 'harness/guard', n))]
  .reduce((s, f) => s + fs.readFileSync(f, 'utf8').split('\n').length, 0);

function runLoop(opts) {
  const { repo } = opts;
  const branch = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  if (branch === 'main' || branch === 'master') throw new Error(`refusing to run on ${branch}: use a loop branch`);
  // A round revert restores the whole worktree, so uncommitted work there would be lost.
  if (changes(repo).length) throw new Error('refusing to run on a dirty worktree: commit or stash first');
  // The driver's own logs must not show up as worktree changes (they would fail the path check).
  const rel = path.relative(repo, opts.out);
  if (!/^\.\.([\\/]|$)/.test(rel) && !path.isAbsolute(rel) && spawnSync('git', ['check-ignore', '-q', rel || '.'], { cwd: repo }).status !== 0)
    throw new Error(`--out ${opts.out} is inside the worktree and not ignored by git`);
  // One run per worktree: a second run's revert would wipe the first run's round.
  const lock = path.resolve(repo, git(repo, 'rev-parse', '--git-dir').trim(), 'auto-eval-loop.lock');
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch { throw new Error(`another run holds ${lock}; delete it if no run is active`); }
  try { return loop(opts, branch); } finally { fs.rmSync(lock, { force: true }); }
}

function loop({ repo, out, agent, check, fuzz, holdout, maxRounds = 10, caps = CAPS, ledger = [], ledgerFile, now = Date.now }, branch) {
  fs.mkdirSync(out, { recursive: true });
  const questions = [], base = guardLines(repo), startHead = git(repo, 'rev-parse', 'HEAD').trim();
  const log = (o) => fs.appendFileSync(path.join(out, 'rounds.jsonl'), JSON.stringify(o) + '\n', 'utf8');
  const keys = (fz) => new Set(fz.findings.map(causeKey));
  const done = (stop, rounds) => {
    if (questions.length) fs.appendFileSync(path.join(out, 'questions.md'), questions.map((q, i) => `${i + 1}. ${q}`).join('\n') + '\n', 'utf8');
    return { stop, rounds, questions, newCommits: Number(git(repo, 'rev-list', '--count', `${startHead}..HEAD`).trim()) };
  };
  // Fuzz first: nothing to fix means no agent call and no spend.
  let last = fuzz(repo);
  if (last.error) { questions.push(`The fuzzer did not finish before round 1 (${last.error}).`); return done('fuzz-error', 0); }
  // Holdout: a fuzz run on a seed the agent never sees. A fix tuned to the shown cases must not add causes there.
  const unfinished = (h) => !h || h.error || !Array.isArray(h.findings);
  let hidden = holdout && last.findings.length ? holdout(repo) : null;
  if (holdout && last.findings.length && unfinished(hidden)) {
    questions.push(`The holdout fuzz did not finish before round 1 (${(hidden && hidden.error) || 'no result'}).`); return done('fuzz-error', 0);
  }
  let quiet = 0, round = 0;
  for (; round < maxRounds; round++) {
    if (!last.findings.length) return done('clean', round);
    // Reserve the round's cap in the shared ledger before the call, settle to the real cost after it.
    // shortcut: no lock around read + reserve; two runs started in the same instant can both pass. Manual runs only.
    if (ledgerFile) ledger = readLedger(ledgerFile);
    const b = budgetStop(ledger, now(), caps, RUN_BUDGET);
    if (b) { questions.push(`Budget stop before round ${round + 1}: ${b}.`); return done('budget', round); }
    const spend = (e) => { ledger.push(e); if (ledgerFile) fs.appendFileSync(ledgerFile, JSON.stringify(e) + '\n', 'utf8'); };
    const at = now();
    spend({ at, cost: RUN_BUDGET, round: round + 1, reserve: true });
    const head = git(repo, 'rev-parse', 'HEAD').trim();
    const r = agent(round + 1, repo, last.findings) || {};
    const cost = r.cost == null ? RUN_BUDGET : r.cost;
    if (cost !== RUN_BUDGET) spend({ at, cost: cost - RUN_BUDGET, round: round + 1, settle: true });
    for (const q of r.questions || []) questions.push(`Round ${round + 1} (agent): ${q}`);
    const entry = { round: round + 1, at: new Date(at).toISOString(), cost };
    // The agent may only edit files: a commit or branch switch would slip past the worktree checks below.
    const nowBranch = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), nowHead = git(repo, 'rev-parse', 'HEAD').trim();
    if (nowBranch !== branch || nowHead !== head) {
      questions.push(`Round ${round + 1}: the agent moved ${nowBranch !== branch ? `the branch to ${nowBranch}` : `HEAD to ${nowHead.slice(0, 7)}`}; stopped, nothing committed (needs human).`);
      log({ ...entry, verdict: 'head' }); return done('head', round + 1);
    }
    const changed = changes(repo);
    entry.changed = changed.map((c) => c.path);
    const outside = changed.filter((c) => !pathAllowed(c.path));
    if (outside.length) {
      revert(repo, changed);
      questions.push(`Round ${round + 1}: changed files outside the allowlist, reverted and stopped: ${outside.map((c) => c.path).join(', ')}`);
      log({ ...entry, verdict: 'path' }); return done('path', round + 1);
    }
    const reject = (verdict, q) => { revert(repo, changed); questions.push(`Round ${round + 1}: ${q}; reverted (needs human).`); return verdict; };
    let verdict = changed.length ? 'candidate' : 'no-change';
    // shortcut: counts non-blank, non-comment added lines, not executed cases; the human PR review checks the cases.
    const addedCases = changed.some((c) => c.path === TEST_FILE) ? git(repo, 'diff', '-U0', 'HEAD', '--', TEST_FILE).split('\n').filter((l) => /^\+(?!\+\+)\s*(?!\/\/)\S/.test(l)).length : 0;
    const removed = changed.some((c) => c.path === TEST_FILE) && /^-(?!--)/m.test(git(repo, 'diff', '-U0', 'HEAD', '--', TEST_FILE));
    if (r.error) verdict = reject('agent-failed', `the agent run failed (${r.error})`);
    else if (removed) verdict = reject('loosened', `removed or changed existing lines in ${TEST_FILE}`);
    else if (changed.some((c) => c.path !== TEST_FILE) && !addedCases) verdict = reject('no-regression-case', `guard code changed without new cases in ${TEST_FILE}`);
    else if (changed.length && !check(repo)) verdict = reject('tests-failed', "guard tests failed (or timed out) after the agent's change");
    let fz = last;
    if (verdict === 'candidate') {
      fz = fuzz(repo);
      if (fz.error) {
        revert(repo, changed);
        questions.push(`Round ${round + 1}: the fuzzer did not finish (${fz.error}); round reverted and stopped.`);
        log({ ...entry, verdict: 'fuzz-error' }); return done('fuzz-error', round + 1);
      }
      // Commit only a real improvement: fewer causes and none that were not there before.
      const before = keys(last), after = keys(fz), added = [...after].filter((k) => !before.has(k));
      if (added.length || after.size >= before.size) {
        verdict = reject('no-improvement', `the change ${added.length ? `added ${added.length} new mismatch cause(s)` : 'fixed no mismatch cause'}`);
        fz = last;
      } else {
        const hid = holdout ? holdout(repo) : null;
        // A missing holdout result is a failure, never a pass.
        if (holdout && unfinished(hid)) {
          revert(repo, changed);
          questions.push(`Round ${round + 1}: the holdout fuzz did not finish (${(hid && hid.error) || 'no result'}); round reverted and stopped.`);
          log({ ...entry, verdict: 'fuzz-error' }); return done('fuzz-error', round + 1);
        }
        const hiddenAdded = hid ? [...keys(hid)].filter((k) => !keys(hidden).has(k)).length : 0;
        if (hiddenAdded) {
          verdict = reject('holdout-regressed', `the change added ${hiddenAdded} new mismatch cause(s) on the holdout seed`);
          fz = last;
        } else {
          if (hid) hidden = hid;
          git(repo, 'add', '-A'); git(repo, 'commit', '-qm', `test(guard): auto-eval round ${round + 1}`); verdict = 'committed';
        }
      }
    }
    log({ ...entry, verdict, findings: fz.findings.length, causes: keys(fz).size, msPerCall: fz.msPerCall });
    if (verdict === 'committed') {
      const grown = guardLines(repo) - base;
      if (grown > MAX_GROWTH) { questions.push(`Guard grew ${grown} lines in this run (limit ${MAX_GROWTH}); stopped for review.`); return done('growth', round + 1); }
      if (fz.msPerCall > MAX_MS) { questions.push(`decide() took ${fz.msPerCall.toFixed(1)} ms per call over the fuzz corpus (limit ${MAX_MS}); stopped for review.`); return done('slow', round + 1); }
    }
    last = fz;
    // Stuck: 3 rounds in a row without a committed improvement.
    quiet = verdict === 'committed' ? 0 : quiet + 1;
    if (quiet >= QUIET_ROUNDS) return done('quiet', round + 1);
  }
  return done(last.findings.length ? 'max-rounds' : 'clean', round);
}

// One example per cause keeps the prompt short; the agent does not rerun the fuzzer.
const examples = (findings) => [...new Map(findings.map((f) => [causeKey(f), f])).values()].slice(0, 20)
  .map((f) => `- ${f.kind} ${f.rule} [${[...new Set(f.variations || [])].join('+')}] ${f.host}/${f.tool} expected=${JSON.stringify(f.expected)} got=${(f.actual || []).join(':')} ${JSON.stringify(f.command)}`).join('\n');
const PROMPT = (findings) => `You are one round of the guard auto-eval loop. Work only in this repository, on the current branch.
1. The driver already ran the guard fuzzer (tests/guard-fuzz.js). Mismatches, one example per cause ("fire" = should be blocked but was not, "pass" = harmless but blocked):
${examples(findings)}
2. Pick ONE cause (same rule, variation kind and expected/actual). Fix it once in the shared code under harness/guard/ (shell.js, checks.js, decide.js or log.js) or harness/guard-hook.js.
3. Append regression cases to harness/guard-hook.test.js: the must-block form and its must-pass look-alike. Never change or remove existing lines.
4. Run node harness/guard-hook.test.js until it passes. Do not edit any other file, do not commit, do not switch branches, do not push, and leave no temp files.
5. If the fix would need a spec or config change, loosening a check, or more than one cause, change nothing and say why.
End your reply with one line per open question, each starting with "QUESTION:".`;

function main() {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
  const repo = path.resolve(arg('repo', process.cwd()));
  const spec = arg('spec', 'group1');
  // Shared across worktrees: the main checkout's _claude/ (git common dir's parent).
  const root = path.dirname(path.resolve(repo, git(repo, 'rev-parse', '--git-common-dir').trim()));
  const runs = path.join(root, '_claude', '2026-12-08_auto-eval-loop', 'runs');
  const out = path.resolve(arg('out', path.join(runs, new Date().toISOString().replace(/[:.]/g, '-'))));
  const ledgerFile = path.join(runs, 'ledger.jsonl');
  fs.mkdirSync(runs, { recursive: true });
  // Runs in the real home (installed harness guard applies), so the current claude login works; a token only overrides it.
  const oauth = process.env.HARNESS_EVAL_TOKEN || process.env.CLAUDE_CODE_OAUTH_TOKEN;
  const env = { ...process.env };
  if (oauth) env.CLAUDE_CODE_OAUTH_TOKEN = oauth;
  delete env.HARNESS_EVAL_TOKEN;

  const agent = (round, _repo, findings) => {
    const r = spawnSync('claude', ['-p', '--output-format', 'json', '--max-budget-usd', String(RUN_BUDGET), '--allowedTools', 'Bash', 'Read', 'Edit', 'Write'],
      { cwd: repo, env, input: PROMPT(findings), encoding: 'utf8', shell: true, timeout: 20 * 60e3 });
    let j = {};
    try { j = JSON.parse(r.stdout); } catch { j = { result: `${r.stdout}${r.stderr}` }; }
    fs.writeFileSync(path.join(out, `round-${String(round).padStart(2, '0')}.json`), JSON.stringify(j, null, 2), 'utf8');
    const questions = String(j.result || '').split('\n').filter((l) => /^QUESTION:/.test(l.trim())).map((l) => l.trim().slice(9).trim());
    const error = r.error ? String(r.error.code || r.error) : r.status !== 0 ? `exit ${r.status}` : j.is_error || j.subtype !== 'success' ? `result ${j.subtype || 'unparsed'}` : null;
    return { cost: j.total_cost_usd, questions, error };
  };
  // A hung guard must fail the round, not hang the driver.
  const check = () => spawnSync(process.execPath, ['harness/guard-hook.test.js'], { cwd: repo, stdio: 'ignore', timeout: 5 * 60e3 }).status === 0;
  const fuzzSeed = (seed) => () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ael-fuzz-'));
    const r = spawnSync(process.execPath, ['tests/guard-fuzz.js', '--spec', spec, '--seed', String(seed), '--out', dir], { cwd: repo, encoding: 'utf8', timeout: 10 * 60e3 });
    // Exit 1 only means mismatches were found; without the summary line the run did not finish.
    const m = /^spec=\S+ seed=\S+ checks=\d+ .* msPerDecide=([\d.]+)/m.exec(r.stdout || '');
    if (!m || (r.status !== 0 && r.status !== 1)) { fs.rmSync(dir, { recursive: true, force: true }); return { error: r.error ? String(r.error.code || r.error) : `exit ${r.status}: ${String(r.stderr || '').trim().split('\n').pop()}` }; }
    const findings = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))).filter((f) => f.kind === 'fire' || f.kind === 'pass');
    fs.rmSync(dir, { recursive: true, force: true });
    return { findings, msPerCall: Number(m[1]) };
  };

  // Fresh per run and kept out of the prompt and the worktree, so the agent cannot tune to it.
  const holdoutSeed = require('crypto').randomInt(2, 2 ** 31);
  fs.mkdirSync(out, { recursive: true });
  const res = runLoop({ repo, out, agent, check, fuzz: fuzzSeed(1), holdout: fuzzSeed(holdoutSeed), maxRounds: Number(arg('max-rounds', 10)), ledgerFile });
  console.log(`stop=${res.stop} rounds=${res.rounds} commits=${res.newCommits} questions=${res.questions.length} holdoutSeed=${holdoutSeed} out=${out}`);
  // Publish only this run's own commits, and never after the agent moved HEAD or the branch.
  if (process.argv.includes('--open-pr') && res.newCommits > 0 && res.stop !== 'head') {
    git(repo, 'push', '-u', 'origin', 'HEAD');
    const body = path.join(out, 'pr-body.md');
    fs.writeFileSync(body, `Auto-eval loop run (stop: ${res.stop}, rounds: ${res.rounds}).\n\nRun Codex review on the branch diff before merging.\n\n## Questions\n\n${res.questions.map((q, i) => `${i + 1}. ${q}`).join('\n') || 'none'}\n`, 'utf8');
    console.log(execFileSync('gh', ['pr', 'create', '--draft', '--title', 'test(guard): auto-eval loop fixes', '--body-file', body], { cwd: repo, encoding: 'utf8' }).trim());
  }
}

module.exports = { causeKey, pathAllowed, budgetStop, runLoop, ALLOWED };
if (require.main === module) main();
