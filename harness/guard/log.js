const { FREQUENT, ruleOn } = require('./settings');
const { normalize } = require('./shell');

// shortcut: known shapes only (KEY=value, Bearer/Basic, common token prefixes); README tells users to check before sharing.
const SECRET_VALUES = [
  // First, before KEY: below reads "-u APIKEY: url" as a key/value pair.
  // curl -u user:pass, -u KEY:, -u :pass, -uuser:pass, -u "user:pass with spaces": the whole value
  [/(\bcurl\b[^|;&\n]*?\s(?:-u|--user)(?:[\s=]+|(?=[^\s-])))(?:"[^"]*"|'[^']*'|\S+)/gi, '$1***'],
  [/(\/\/)[^\s/@]+@/g, '$1***@'], // URL credentials
  [/\b([\w.-]*(?:key|token|secret|passw(?:or)?d|pwd|auth|credential|api)[\w.-]*\s*[=:]\s*)(["']?)[^\s"'&|;]+\2/gi, '$1$2***$2'],
  [/\b(Bearer|Basic)\s+[^\s"']+/gi, '$1 ***'],
  [/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g, '***'], // JWT
  [/\b((?:sig|signature)=)[^\s"'&|;]+/gi, '$1***'], // signed URLs (SAS sig=)
  [/\b(?:sk-(?:proj-|ant-)?|gh[pousr]_|github_pat_|glpat-|xox[abpr]-|AKIA|AIza)[\w-]{6,}/g, '***'],
];
const maskSecrets = (s) => SECRET_VALUES.reduce((t, [re, to]) => t.replace(re, to), s);

// One guard-log line per blocked/asked call. Never file contents: target paths if known, else the command (masked, truncated).
function logEntry(input, host, d, now = new Date()) {
  const n = normalize(input, host);
  const tool = host === 'agy' ? (input.toolCall || {}).name : input.tool_name;
  const paths = [...(n.writePaths || []), ...(n.readPaths || [])].filter(Boolean);
  const target = maskSecrets(paths.length ? paths.join(' ') : n.cmd || ''); // mask first, then truncate below
  const e = { time: now.toISOString(), cli: host, tool: String(tool || ''), rule: d[2], decision: d[0], target: target.slice(0, 200) };
  if (input.permission_mode) e.mode = String(input.permission_mode); // shows why an ask became a deny
  return e;
}

const LOG_MAX = 1024 * 1024;

// Counts of blocked/asked calls in the last `days` days, top 5 rules; broken lines are skipped.
// opts: the current on/off lists, so a rule that is already off gets no hint.
function summarize(lines, now = new Date(), days = 7, opts = {}) {
  const since = now.getTime() - days * 864e5, groups = new Map();
  let total = 0, errors = 0;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e || !(Date.parse(e.time) >= since)) continue;
    if (e.rule === GUARD_ERROR) { errors++; continue; }
    total++;
    const key = `${e.rule} ${e.decision}`;
    const g = groups.get(key) || { rule: e.rule, decision: e.decision, n: 0, cli: {} };
    g.n++; g.cli[e.cli] = (g.cli[e.cli] || 0) + 1;
    groups.set(key, g);
  }
  const failed = errors ? [`  warning: the guard failed ${errors} times and let those calls through. A CLI update may have changed its input; run the guard tests.`] : [];
  if (!total) return [`guard log (last ${days} days): nothing blocked`, ...failed];
  const top = [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  const perRule = new Map();
  for (const g of groups.values()) perRule.set(g.rule, (perRule.get(g.rule) || 0) + g.n);
  // harness-self is never suggested: switching off the guard's own protection should not look routine.
  const frequent = [...perRule].filter(([rule, n]) => n >= FREQUENT && rule !== 'harness-self' && ruleOn(rule, opts));
  return [`guard log (last ${days} days): ${total} blocked or asked`, ...top.map((g) =>
    `  ${String(g.rule).padEnd(12)} ${String(g.decision).padEnd(5)} ${String(g.n).padStart(3)}  (${Object.entries(g.cli).map(([c, n]) => `${c} ${n}`).join(', ')})`),
    ...frequent.map(([rule, n]) => `  hint: ${rule} stopped ${n} calls. If it only gets in the way, turn it off in the guard settings (guard-settings.ps1).`), ...failed];
}
// Log rule for a guard that threw: the call is still allowed (a guard bug must not stop all work), but it shows in the summary.
const GUARD_ERROR = 'guard-error';

module.exports = { maskSecrets, logEntry, LOG_MAX, summarize, GUARD_ERROR };
