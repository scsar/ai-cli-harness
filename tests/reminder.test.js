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
  fs.writeFileSync(path.join(hookDir, 'harness-reminder.md'), 'HARNESS REMINDER\n1. rule\n');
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
  console.log('reminder: OK');
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}
