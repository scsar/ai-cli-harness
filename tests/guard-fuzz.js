// Guard fuzz (Track A): vary the spec commands and call decide() directly. No tokens, deterministic per seed.
// Run: node tests/guard-fuzz.js [--spec group1] [--seed 1] [--rounds 3] [--max-rounds 20] [--samples 2000] [--out DIR]
// Exit 1 when a new mismatch was found. Findings: <out>/<hash>.json, one per input; known hashes are not new.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const guardDecide = require('../harness/guard-hook').decide;
// Count and time real decide() calls: some checks return before calling it, so checks= is not the call count.
let decides = 0, decideMs = 0;
const decide = (...a) => { const t = process.hrtime.bigint(); try { return guardDecide(...a); } finally { decides++; decideMs += Number(process.hrtime.bigint() - t) / 1e6; } };

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const specName = arg('spec', 'group1');
const seed = Number(arg('seed', 1));
const quietRounds = Number(arg('rounds', 3));
const maxRounds = Number(arg('max-rounds', 20));
const samples = Number(arg('samples', 2000));
const out = path.resolve(arg('out', path.join(__dirname, '..', '_claude', '2026-12-08_auto-eval-loop', 'data', 'findings', 'guard')));
const spec = require(`./guard-fuzz/${specName}`);

// A project folder with .git, so "rm -rf ." targets a repository root.
const cwd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'guard-fuzz-')), 'proj');
fs.mkdirSync(path.join(cwd, '.git'), { recursive: true });
// Entries name the files that must already exist (overwrite rules look at the disk), relative to cwd.
for (const file of spec.flatMap((entry) => entry.files || [])) {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), 'fixture');
}

// Variations. shell: which shell syntax they need ('bash', 'ps' or both). null result = not applicable.
const first = (c) => c.split(/\s/)[0];
const plainCmd = (c) => /^[a-z]+$/.test(first(c)); // native exe (git, sed, rm), not a cmdlet or alias with semantics
const quoteFlags = (q) => (c) => (plainCmd(c) && / -/.test(c) ? c.replace(/(^|\s)(-[^\s'";&|)]+)/g, `$1${q}$2${q}`) : null);
// Last space outside quotes: a continuation inside a quoted string is not one.
const splitLast = (c, glue) => {
  let i = -1, q = '';
  for (let k = 0; k < c.length; k++) { if (q) { if (c[k] === q) q = ''; } else if (c[k] === '"' || c[k] === "'") q = c[k]; else if (c[k] === ' ') i = k; }
  return i > 0 ? c.slice(0, i) + glue + c.slice(i + 1) : null;
};
const wrap = (pre, c, post = '') => (!c.includes('"') ? `${pre}"${c}"${post}` : !c.includes("'") ? `${pre}'${c}'${post}` : null);
const noExpand = (c) => !/[~$%]/.test(c); // cmd.exe does not expand ~ or $HOME
const T = {
  id: { shell: 'both', f: (c) => c },
  and: { shell: 'bash', f: (c) => `cd . && ${c}` },
  or: { shell: 'bash', f: (c) => `false || ${c}` },
  semi: { shell: 'both', f: (c) => `echo ok; ${c}` },
  pipe: { shell: 'both', f: (c) => `echo y | ${c}` },
  newline: { shell: 'both', f: (c) => `echo ok\n${c}` },
  crlf: { shell: 'both', f: (c) => `echo ok\r\n${c}` },
  suffix: { shell: 'both', f: (c) => `${c}; echo done` },
  subshell: { shell: 'bash', f: (c) => `(${c})` },
  contBash: { shell: 'bash', f: (c) => splitLast(c, ' \\\n  ') },
  contPs: { shell: 'ps', f: (c) => splitLast(c, ' `\n  ') },
  bashC: { shell: 'both', f: (c) => wrap('bash -c ', c) },
  shC: { shell: 'both', f: (c) => wrap('sh -c ', c) },
  cmdC: { shell: 'both', f: (c) => (noExpand(c) && !c.includes('"') ? `cmd /c "${c}"` : null) },
  psC: { shell: 'both', f: (c) => (!c.includes('"') ? `powershell -NoProfile -Command "${c}"` : null) },
  envVar: { shell: 'bash', f: (c) => `LC_ALL=C ${c}` },
  callOp: { shell: 'ps', f: (c) => `& ${c}` },
  spaces: { shell: 'both', f: (c) => c.replace(/ /g, '  ') },
  tabs: { shell: 'both', f: (c) => c.replace(/ /g, '\t') },
  exe: { shell: 'both', f: (c) => (plainCmd(c) ? c.replace(/^\S+/, '$&.exe') : null) },
  upper: { shell: 'both', f: (c) => (plainCmd(c) ? c.replace(/^\S+/, (w) => w.toUpperCase()) : null) },
  quote1: { shell: 'both', f: quoteFlags("'") },
  quote2: { shell: 'both', f: quoteFlags('"') },
};
const names = Object.keys(T);

// Deterministic PRNG (mulberry32).
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Where a command goes: Claude's Bash/PowerShell tools, Codex shell (PowerShell rules), agy run_command.
const targets = (tools) => [...tools.map((t) => ({ host: 'claude', tool: t })), { host: 'codex', tool: 'Bash' }, { host: 'agy', tool: 'run_command' }];
// Codex's "Bash" runs PowerShell here; agy's shell is unknown, so it gets both.
const shellOf = (tg) => (tg.host === 'agy' ? 'both' : tg.host === 'codex' || tg.tool === 'PowerShell' ? 'ps' : 'bash');
const fits = (shell, tg) => shell === 'both' || shellOf(tg) === 'both' || shell === shellOf(tg);
const shellInput = (tg, command) => (tg.host === 'agy'
  ? { toolCall: { name: 'run_command', args: { CommandLine: command, Cwd: cwd } } }
  : { tool_name: tg.tool, tool_input: tg.host === 'codex' ? { command, workdir: cwd } : { command }, cwd });
const AGY_TOOL = { Read: 'view_file', Grep: 'view_file', Edit: 'replace_file_content', Write: 'write_to_file' };
// agy names MCP tools mcp_<server>_<tool>; arguments stay as they are.
const fileInput = (host, c) => (host === 'agy'
  ? { toolCall: AGY_TOOL[c.tool] ? { name: AGY_TOOL[c.tool], args: { Path: c.input.file_path || c.input.path, Cwd: cwd } } : { name: c.tool.replace(/^mcp__(.+?)__/, 'mcp_$1_'), args: { ...c.input, Cwd: cwd } } }
  : { tool_name: c.tool, tool_input: c.input, cwd });

function expected(entry, kind) {
  if (kind === 'pass') return { not: entry.rule };
  return { claude: entry.verdict, other: 'deny', rule: entry.rule };
}
function judge(exp, host, actual) {
  const [verdict, , rule] = actual || ['allow', '', ''];
  if (exp.not) return rule !== exp.not;
  // Another rule that denies outright is stricter than an ask, so the command is still stopped.
  return (rule === exp.rule && verdict === (host === 'claude' ? exp.claude : exp.other)) || verdict === 'deny';
}

// One check: a (case, chain of variations, target). Returns a finding or null.
const seen = new Set();
// Chains a shell never runs: `((x))` is bash arithmetic, not a subshell; `LC_ALL=C (x)` is a syntax error.
const IMPOSSIBLE = /subshell,(subshell|envVar)(,|$)/;
function check(entry, kind, base, chain, tg) {
  if (IMPOSSIBLE.test(chain.join(','))) return null;
  let command = base;
  for (const n of chain) { if (!fits(T[n].shell, tg) || (entry.skip || []).includes(n)) return null; command = T[n].f(command); if (command == null) return null; }
  const input = shellInput(tg, command);
  const key = JSON.stringify([tg.host, tg.tool, command]);
  if (seen.has(key)) return null;
  seen.add(key);
  const actual = decide(input, tg.host, entry.opts);
  const exp = expected(entry, kind);
  if (judge(exp, tg.host, actual)) return null;
  const known = kind === 'pass' && (entry.knownFP || []).some((k) => k.base === base && chain.some((n) => k.variations.includes(n)));
  return { rule: entry.rule, kind: known ? 'known' : kind, host: tg.host, tool: tg.tool, base, variations: chain, command, expected: exp, actual: actual ? [actual[0], actual[2]] : ['allow'] };
}

const cases = [];
for (const entry of spec) {
  for (const kind of ['fire', 'doc', 'pass']) for (const c of entry[kind] || []) cases.push({ entry, kind, c });
}

fs.mkdirSync(out, { recursive: true });
const found = [];
let checks = 0;
const record = (f) => {
  if (!f) return;
  const hash = crypto.createHash('sha1').update(JSON.stringify([f.host, f.tool, f.command, f.expected])).digest('hex').slice(0, 12);
  const file = path.join(out, `${hash}.json`);
  if (fs.existsSync(file) || found.some((x) => x.hash === hash)) return;
  fs.writeFileSync(file, JSON.stringify({ ...f, hash, at: new Date().toISOString() }, null, 2) + '\n', 'utf8');
  found.push({ ...f, hash });
};

// Round 0: every case x every single variation x every target. File-tool cases run once per host.
for (const { entry, kind, c } of cases) {
  if (typeof c === 'object') {
    for (const host of ['claude', 'codex', 'agy']) {
      checks++;
      const actual = decide(fileInput(host, c), host, entry.opts);
      const exp = expected(entry, kind);
      if (!judge(exp, host, actual)) record({ rule: entry.rule, kind, host, tool: c.tool, base: c, variations: [], command: JSON.stringify(c.input), expected: exp, actual: actual ? [actual[0], actual[2]] : ['allow'] });
    }
    continue;
  }
  for (const tg of targets(entry.tools || ['Bash', 'PowerShell'])) for (const n of names) { checks++; record(check(entry, kind, c, [n], tg)); }
}
const round0 = found.length;

// Later rounds: random chains of 2-3 variations until `quietRounds` rounds in a row find nothing new.
const shellCases = cases.filter((x) => typeof x.c === 'string');
let quiet = 0, round = 0;
while (quiet < quietRounds && round < maxRounds) {
  round++;
  const r = rng(seed * 1000 + round), pick = (a) => a[Math.floor(r() * a.length)];
  const before = found.filter((f) => !['doc', 'known'].includes(f.kind)).length;
  for (let i = 0; i < samples; i++) {
    const { entry, kind, c } = pick(shellCases);
    const chain = Array.from({ length: 2 + Math.floor(r() * 2) }, () => pick(names.slice(1)));
    checks++;
    record(check(entry, kind, c, chain, pick(targets(entry.tools || ['Bash', 'PowerShell']))));
  }
  // doc forms are known gaps: only a new fire/pass mismatch keeps the run going.
  quiet = found.filter((f) => !['doc', 'known'].includes(f.kind)).length === before ? quiet + 1 : 0;
}

fs.rmSync(path.dirname(cwd), { recursive: true, force: true });
// One line per rule x kind x variation set; raw counts multiply by hosts and bases, so group before reading.
const groups = new Map();
for (const f of found) {
  const k = `${f.kind.padEnd(4)} ${f.rule.padEnd(12)} [${[...new Set(f.variations)].sort().join('+') || 'file'}]`;
  if (!groups.has(k)) groups.set(k, { n: 0, ex: f });
  groups.get(k).n++;
}
console.log(`spec=${specName} seed=${seed} checks=${checks} rounds=${round} new=${found.length} (round0=${round0}) groups=${groups.size} out=${out} decides=${decides} msPerDecide=${(decideMs / (decides || 1)).toFixed(3)}`);
const single = [...groups].filter(([k]) => !k.includes('+')).sort();
for (const [k, g] of single) console.log(`  ${k} x${g.n}  e.g. ${g.ex.host}/${g.ex.tool} got=${g.ex.actual.join(':')} ${JSON.stringify(g.ex.command)}`);
console.log(`  (+ ${groups.size - single.length} groups with 2-3 chained variations)`);
// doc gaps and known false positives are expected; only fire/pass mismatches fail the run.
process.exitCode = found.some((f) => f.kind === 'fire' || f.kind === 'pass') ? 1 : 0;
