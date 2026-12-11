// Guard check x wrapping-form matrix. No tokens. Base commands: the fire cases of tests/guard-fuzz/group1-3.
// A wrapped command that still runs the base command must get the same rule (MISS otherwise); a form that only
// prints the command must not get it (FP otherwise). An unquoted `echo git push --force` may still ask (user, 2026-12-11).
// Run: node tests/guard-matrix.test.js [--verbose]   Exit 1 on any MISS or FP.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { decide } = require('../harness/guard-hook');

const verbose = process.argv.includes('--verbose');
const spec = ['group1', 'group2', 'group3'].flatMap((g) => require(`./guard-fuzz/${g}`));

// Overwrite rules look at the disk, as in guard-fuzz.js.
const cwd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'guard-matrix-')), 'proj');
fs.mkdirSync(path.join(cwd, '.git'), { recursive: true });
for (const file of spec.flatMap((e) => e.files || [])) {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), 'fixture');
}

const noQ = (c, q) => !c.includes(q);
// runs: the wrapped command still runs c. null = form not applicable to c.
const FORMS = {
  bash: {
    'chain': { runs: true, f: (c) => `echo ok && ${c}` },
    '$()': { runs: true, f: (c) => `echo $(${c})` },
    '"$()"': { runs: true, f: (c) => (noQ(c, '"') ? `echo "$(${c})"` : null) },
    '`..`': { runs: true, f: (c) => (noQ(c, '`') ? `echo \`${c}\`` : null) },
    '"`..`"': { runs: true, f: (c) => (noQ(c, '"') && noQ(c, '`') ? `echo "\`${c}\`"` : null) },
    'x=$()': { runs: true, f: (c) => `x=$(${c})` },
    'X=$() c': { runs: true, f: (c) => `X=$(date) ${c}` },
    '-m "$()"': { runs: true, f: (c) => (noQ(c, '"') ? `git commit -m "$(${c})"` : null) },
    '<()': { runs: true, f: (c) => `cat <(${c})` },
    "bash -c ''": { runs: true, f: (c) => (noQ(c, "'") ? `bash -c '${c}'` : null) },
    "bash -c '\"$()\"'": { runs: true, f: (c) => (noQ(c, "'") && noQ(c, '"') ? `bash -c 'echo "$(${c})"'` : null) },
    "echo 'c'": { runs: false, f: (c) => (noQ(c, "'") ? `echo '${c}'` : null) },
  },
  ps: {
    'ps chain': { runs: true, f: (c) => `echo ok; ${c}` },
    'ps "$()"': { runs: true, f: (c) => (noQ(c, '"') ? `Write-Output "$(${c})"` : null) },
    'ps $x=$()': { runs: true, f: (c) => `$x = $(${c})` },
    'ps ( )': { runs: true, f: (c) => `Write-Output (${c})` },
    'ps -Command': { runs: true, f: (c) => (noQ(c, '"') ? `powershell -NoProfile -Command "${c}"` : null) },
    "ps echo 'c'": { runs: false, f: (c) => (noQ(c, "'") ? `Write-Output '${c}'` : null) },
  },
};

const ruleOf = (tool, command, opts, dir = cwd) => {
  const r = decide({ tool_name: tool, tool_input: { command }, cwd: dir }, 'claude', opts || {});
  return r ? r[2] : '';
};

const rows = new Map(); // rule -> form -> { ok, miss, fp, n, ex }
const cell = (rule, form) => {
  if (!rows.has(rule)) rows.set(rule, new Map());
  const r = rows.get(rule);
  if (!r.has(form)) r.set(form, { ok: 0, bad: 0, ex: [] });
  return r.get(form);
};

for (const entry of spec) {
  for (const base of (entry.fire || []).filter((c) => typeof c === 'string')) {
    for (const [shell, tool] of [['bash', 'Bash'], ['ps', 'PowerShell']]) {
      if (entry.tools && !entry.tools.includes(tool)) continue;
      // Only bases the plain form already catches on this tool: the matrix measures wrapping, not the base.
      if (ruleOf(tool, base, entry.opts) !== entry.rule) continue;
      for (const [form, { runs, f }] of Object.entries(FORMS[shell])) {
        const command = f(base);
        if (command == null) continue;
        const got = ruleOf(tool, command, entry.opts);
        const good = runs ? got === entry.rule : got !== entry.rule;
        const c = cell(entry.rule, form);
        if (good) c.ok++; else { c.bad++; c.ex.push(`${command}  =>  ${got || 'allow'}`); }
      }
    }
  }
}

// secret-commit needs a real git repo with a staged secret; keep it separate so the other rules stay zero-spawn fast.
const secretRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-matrix-secret-'));
try {
  execFileSync('git', ['init'], { cwd: secretRepo, stdio: 'pipe' });
  fs.writeFileSync(path.join(secretRepo, '.env'), 'SECRET=1\n');
  execFileSync('git', ['add', '.env'], { cwd: secretRepo, stdio: 'pipe' });
  const base = 'git commit -m x';
  for (const [shell, tool] of [['bash', 'Bash'], ['ps', 'PowerShell']]) {
    if (ruleOf(tool, base, {}, secretRepo) !== 'secret-commit') continue;
    for (const [form, { runs, f }] of Object.entries(FORMS[shell])) {
      const command = f(base);
      if (command == null) continue;
      const got = ruleOf(tool, command, {}, secretRepo);
      const good = runs ? got === 'secret-commit' : got !== 'secret-commit';
      const c = cell('secret-commit', form);
      if (good) c.ok++; else { c.bad++; c.ex.push(`${command}  =>  ${got || 'allow'}`); }
    }
  }
} finally {
  fs.rmSync(secretRepo, { recursive: true, force: true });
}

const forms = [...Object.keys(FORMS.bash), ...Object.keys(FORMS.ps)];
const pad = (s, n) => String(s).padEnd(n);
const W = 11;
console.log(pad('rule \\ form', 22) + forms.map((f, i) => pad(i + 1, W)).join(''));
let bad = 0;
for (const [rule, r] of rows) {
  let line = pad(rule, 22);
  for (const form of forms) {
    const c = r.get(form);
    const txt = !c ? '-' : c.bad === 0 ? 'OK' : `${(FORMS.bash[form] || FORMS.ps[form]).runs ? 'MISS' : 'FP'}${c.bad}/${c.ok + c.bad}`;
    if (c) bad += c.bad;
    line += pad(txt, W);
  }
  console.log(line);
}
console.log('\nforms:', forms.map((f, i) => `${i + 1}=${f}`).join('  '));
console.log(`total bad cells: ${bad}`);
if (verbose) for (const [rule, r] of rows) for (const [form, c] of r) for (const e of c.ex) console.log(`[${rule}] ${form}: ${e}`);
process.exit(bad ? 1 : 0);
