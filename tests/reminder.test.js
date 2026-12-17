// harness-reminder.js: per-turn reminder, compact rehydration (capped task state), fire log and --summary.
// Run: node tests/reminder.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'reminder-test-'));
try {
  const hookDir = path.join(base, 'home', '.claude');
  fs.mkdirSync(hookDir, { recursive: true });
  const js = path.join(hookDir, 'harness-reminder.js');
  fs.copyFileSync(path.join(__dirname, '..', 'harness', 'harness-reminder.js'), js);
  fs.writeFileSync(path.join(hookDir, 'harness-reminder.md'), 'HARNESS REMINDER\n1. rule\n2. plan\n3. ask separately\n');
  const project = path.join(base, 'proj');
  fs.mkdirSync(path.join(project, '_claude', 'old-task'), { recursive: true });
  fs.mkdirSync(path.join(project, '_claude', 'new-task'), { recursive: true });
  fs.mkdirSync(path.join(project, '_claude', 'archive', 'x'), { recursive: true });
  fs.mkdirSync(path.join(project, 'src'));
  fs.mkdirSync(path.join(project, '.git')); // a repo: the search may go up from src/ to its root
  fs.writeFileSync(path.join(project, '_claude', 'HANDOFF.md'), 'Start here: fix X\n');
  fs.writeFileSync(path.join(project, '_claude', 'old-task', 'README.md'), 'OLD TASK\n');
  fs.writeFileSync(path.join(project, '_claude', 'archive', 'x', 'README.md'), 'ARCHIVED\n');
  fs.writeFileSync(path.join(project, '_claude', 'new-task', 'README.md'), 'NEW TASK ' + 'y'.repeat(1000) + '\n');
  fs.utimesSync(path.join(project, '_claude', 'old-task', 'README.md'), new Date(2000, 1, 1), new Date(2000, 1, 1));
  const run = (args, input) => spawnSync(process.execPath, [js, ...args], { input: JSON.stringify(input || {}), encoding: 'utf8' });

  const prompt = JSON.parse(run(['claude'], { cwd: project }).stdout).hookSpecificOutput;
  assert.strictEqual(prompt.hookEventName, 'UserPromptSubmit');
  assert.doesNotMatch(prompt.additionalContext, /Start here/, 'per-turn reminder carries no task state');

  const ctx = JSON.parse(run(['codex', 'compact'], { cwd: path.join(project, 'src') }).stdout).hookSpecificOutput;
  assert.strictEqual(ctx.hookEventName, 'SessionStart');
  assert.match(ctx.additionalContext, /^HARNESS REMINDER/);
  assert.match(ctx.additionalContext, /Start here: fix X/, 'HANDOFF found from a subfolder');
  assert.match(ctx.additionalContext, /NEW TASK/, 'newest task status file');
  assert.doesNotMatch(ctx.additionalContext, /OLD TASK|ARCHIVED/);
  assert.ok(ctx.additionalContext.indexOf('NEW TASK') < ctx.additionalContext.indexOf('Start here'), 'status file before HANDOFF');

  // A long stale HANDOFF is cut, not the status file.
  fs.writeFileSync(path.join(project, '_claude', 'HANDOFF.md'), 'Start here: fix X\n' + 'z'.repeat(3000));
  const noonUtc = new Date(Date.UTC(2000, 1, 1, 12));
  fs.utimesSync(path.join(project, '_claude', 'HANDOFF.md'), noonUtc, noonUtc);
  const long = JSON.parse(run(['codex', 'compact'], { cwd: project }).stdout).hookSpecificOutput.additionalContext;
  assert.match(long, /NEW TASK y+\n--- .*HANDOFF\.md \(last written 2000-02-01\) ---\nStart here/);
  assert.match(long, /\[cut at 2000 chars/);
  assert.ok(long.length < 2600, `compact context capped (${long.length})`);

  const none = JSON.parse(run(['claude', 'compact'], { cwd: base }).stdout).hookSpecificOutput;
  assert.doesNotMatch(none.additionalContext, /compacted/, 'no _claude/: reminder only');

  // A broken HANDOFF.md (a folder) costs only itself; a _claude file does not stop the walk to the parent's folder.
  fs.rmSync(path.join(project, '_claude', 'HANDOFF.md'));
  fs.mkdirSync(path.join(project, '_claude', 'HANDOFF.md'));
  fs.writeFileSync(path.join(project, 'src', '_claude'), 'not a folder');
  const partial = JSON.parse(run(['claude', 'compact'], { cwd: path.join(project, 'src') }).stdout).hookSpecificOutput.additionalContext;
  assert.match(partial, /NEW TASK/);
  fs.rmSync(path.join(project, '_claude', 'HANDOFF.md'), { recursive: true });
  // the status file now comes first, so the cut lands in it
  let emojiDate = '';
  for (const pad of [1700, 1701]) { // both parities, so the cut lands on a pair's first half once
    fs.writeFileSync(path.join(project, '_claude', 'new-task', 'README.md'), 'x'.repeat(pad) + '\u{1F600}'.repeat(300));
    const raw = run(['claude', 'compact'], { cwd: project }).stdout;
    emojiDate = raw;
    assert.doesNotMatch(raw, /\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i, `no lone high surrogate at the cut (pad ${pad})`);
    assert.match(JSON.parse(raw).hookSpecificOutput.additionalContext, /\u{1F600}\n\[cut at 2000/u);
  }

  // A repo inside the folder: the parent's _claude is other work and stays out; files carry their date.
  const repo = path.join(project, 'repo');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  const inRepo = JSON.parse(run(['claude', 'compact'], { cwd: repo }).stdout).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(inRepo, /NEW TASK|compacted/, 'walk stops at the repo root');
  // Outside git the working folder is the project: a parent's _claude stays out, the folder's own is read.
  const loose = path.join(base, 'loose');
  fs.mkdirSync(path.join(loose, '_claude', 't'), { recursive: true });
  fs.mkdirSync(path.join(loose, 'sub'));
  fs.writeFileSync(path.join(loose, '_claude', 't', 'README.md'), 'LOOSE TASK\n');
  assert.doesNotMatch(JSON.parse(run(['claude', 'compact'], { cwd: path.join(loose, 'sub') }).stdout).hookSpecificOutput.additionalContext, /LOOSE|compacted/, 'no git: no walk up');
  assert.match(JSON.parse(run(['claude', 'compact'], { cwd: loose }).stdout).hookSpecificOutput.additionalContext, /LOOSE TASK/, 'no git: own _claude');
  // _ai/ is the folder's name; an older project's _claude/ is still read, and _ai/ wins when both exist.
  const renamed = path.join(base, 'renamed');
  fs.mkdirSync(path.join(renamed, '_ai', 't'), { recursive: true });
  fs.writeFileSync(path.join(renamed, '_ai', 't', 'README.md'), 'AI TASK\n');
  assert.match(JSON.parse(run(['claude', 'compact'], { cwd: renamed }).stdout).hookSpecificOutput.additionalContext, /AI TASK/, '_ai read');
  fs.mkdirSync(path.join(renamed, '_claude', 't'), { recursive: true });
  fs.writeFileSync(path.join(renamed, '_claude', 't', 'README.md'), 'OLD NAME TASK\n');
  const both = JSON.parse(run(['claude', 'compact'], { cwd: renamed }).stdout).hookSpecificOutput.additionalContext;
  assert.ok(/AI TASK/.test(both) && !/OLD NAME/.test(both), '_ai wins over _claude');
  fs.rmSync(path.join(renamed, '_ai', 't'), { recursive: true });
  assert.match(JSON.parse(run(['claude', 'compact'], { cwd: renamed }).stdout).hookSpecificOutput.additionalContext, /OLD NAME TASK/, 'an empty _ai does not hide _claude');
  assert.match(emojiDate, /\(last written \d{4}-\d{2}-\d{2}\) ---/);

  const log = fs.readFileSync(path.join(hookDir, 'reminder-log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepStrictEqual(log.map(r => `${r.host} ${r.event}`), ['claude prompt', 'codex compact', 'codex compact', ...Array(10).fill('claude compact')]);
  assert.match(run(['--summary']).stdout, /reminder last fired: claude compact .*, claude prompt .*, codex compact /);

  // The log stays bounded.
  fs.writeFileSync(path.join(hookDir, 'reminder-log.jsonl'), `${'{"ts":"t","host":"agy","event":"prompt"}\n'.repeat(8000)}`);
  run(['claude'], {});
  assert.ok(fs.statSync(path.join(hookDir, 'reminder-log.jsonl')).size < 256 * 1024);
  // Cadence: full on the first prompt, short in between, full again every N prompts.
  const stateFile = path.join(hookDir, 'reminder-state.json');
  const cfgFile = path.join(hookDir, 'harness-reminder.json');
  const localFile = path.join(hookDir, 'harness-reminder.local.md');
  const ctxOf = (args, input) => JSON.parse(run(args, input).stdout).hookSpecificOutput.additionalContext;
  const isFull = c => /HARNESS REMINDER\n1\. rule/.test(c);
  const isShort = c => /^HARNESS: the last full HARNESS REMINDER still applies/.test(c) && !isFull(c);
  const kinds = (sid, count, args = ['claude']) => Array.from({ length: count }, () => (isFull(ctxOf(args, { session_id: sid })) ? 'F' : 'S')).join('');

  assert.strictEqual(kinds('s1', 12), 'F' + 'S'.repeat(9) + 'FS', 'default N=10');
  assert.match(ctxOf(['claude'], { session_id: 's1' }), /every 10 turns[^\n]*\n1\. rule\n3\. ask separately$/, 'short turn keeps items 1 (reply language) and 3 (destructive/outward approval)');
  fs.writeFileSync(cfgFile, '{"every":3}');
  assert.strictEqual(kinds('s2', 7), 'FSSFSSF', 'every=3');
  assert.match(ctxOf(['claude'], { session_id: 's2' }), /every 3 turns/);
  fs.writeFileSync(cfgFile, '{"every":1}');
  assert.strictEqual(kinds('s2b', 3), 'FFF', 'every=1 is full every turn');
  fs.writeFileSync(cfgFile, '\uFEFF{"every":1}'); // PowerShell 5.1 Set-Content -Encoding UTF8 adds a BOM
  assert.strictEqual(kinds('s2c', 3), 'FFF', 'BOM config read');
  for (const bad of ['{"every":0}', '{"every":2.5}', '{"every":"3"}', 'not json']) {
    fs.writeFileSync(cfgFile, bad);
    assert.strictEqual(kinds('bad' + bad, 11), 'F' + 'S'.repeat(9) + 'F', 'invalid config falls back to 10: ' + bad);
  }
  fs.rmSync(cfgFile);
  assert.strictEqual(kinds(undefined, 3), 'FFF', 'no session_id: full every time');
  assert.strictEqual(kinds('a', 2) + kinds('b', 2) + kinds('a', 1), 'FSFSS', 'sessions counted separately');
  assert.strictEqual(kinds('codex1', 2, ['codex']), 'FS', 'codex shares the cadence');

  fs.writeFileSync(stateFile, '{not json');
  assert.strictEqual(kinds('c1', 2), 'FS', 'corrupt state: full, then recovers');
  fs.writeFileSync(stateFile, '[1,2]');
  assert.strictEqual(kinds('c2', 2), 'FS', 'non-object state: full, then recovers');

  assert.strictEqual(kinds('k1', 3), 'FSS');
  const comp = JSON.parse(run(['claude', 'compact'], { cwd: base, session_id: 'k1' }).stdout).hookSpecificOutput;
  assert.ok(isFull(comp.additionalContext), 'compact output stays full');
  assert.strictEqual(kinds('k1', 2), 'SS', 'compact stores n=1: next prompt short');
  assert.strictEqual(kinds('k2', 1), 'F');
  // The /clear tip goes to the user only on a Claude compaction, and names HANDOFF only when one exists.
  const tipDir = path.join(base, 'tip');
  fs.mkdirSync(path.join(tipDir, '_ai', 't'), { recursive: true });
  const tip = (args) => JSON.parse(run(args, { cwd: tipDir }).stdout).systemMessage;
  assert.match(tip(['claude', 'compact']), /\/clear/);
  assert.doesNotMatch(tip(['claude', 'compact']), /HANDOFF/);
  fs.writeFileSync(path.join(tipDir, '_ai', 'HANDOFF.md'), 'x\n');
  fs.writeFileSync(path.join(tipDir, '_ai', 't', 'README.md'), 'y'.repeat(3000));
  assert.match(tip(['claude', 'compact']), /\/clear.*HANDOFF/, 'found even when the state text is cut before it');
  assert.strictEqual(tip(['claude']), undefined);
  assert.strictEqual(tip(['codex', 'compact']), undefined);
  run(['claude', 'compact'], { cwd: base, session_id: 'k2' });
  assert.strictEqual(kinds('k2', 1), 'S');

  const seed = {};
  for (let i = 0; i < 205; i++) seed['old' + i] = { n: 1, t: 1000 + i };
  fs.writeFileSync(stateFile, JSON.stringify(seed));
  run(['claude'], { session_id: 'newest' });
  const capped = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.ok(Object.keys(capped).length <= 200, 'at most 200 sessions kept');
  assert.ok(capped.newest, 'newest session kept');
  assert.ok(!capped.old0 && capped.old204, 'oldest dropped first');

  fs.writeFileSync(localFile, 'MY LOCAL RULE\n');
  assert.match(ctxOf(['claude'], { session_id: 'l1' }), /MY LOCAL RULE/, 'local.md on a full turn');
  assert.doesNotMatch(ctxOf(['claude'], { session_id: 'l1' }), /MY LOCAL RULE/, 'no local.md on a short turn');
  fs.writeFileSync(localFile, '<!-- replace harness reminder -->\nONLY MINE\n');
  fs.rmSync(stateFile);
  assert.strictEqual(Array.from({ length: 3 }, () => ctxOf(['claude'], { session_id: 'r1' })).filter(c => c === 'ONLY MINE').length, 3, 'replace mode: full every turn');
  assert.ok(!fs.existsSync(stateFile), 'replace mode writes no state');
  fs.rmSync(localFile);

  console.log('reminder: OK');
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}
