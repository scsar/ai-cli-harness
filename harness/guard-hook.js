// PreToolUse guard: enforce harness rules that text reminders alone do not.
// Usage (Claude Code): node guard-hook.js   (reads hook JSON on stdin)
// Never fails the host: on any internal error it allows the call and logs to stderr.
// The rules live in guard/; the hook loads them inside its try, so a missing module is logged and allowed like any other guard error.
const guard = (m) => require(`./guard/${m}`);
const LOG_MAX = 1024 * 1024;

if (require.main === module && process.argv.includes('--scan-staged')) {
  const idx = process.argv.indexOf('--scan-staged');
  const targetDir = process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--') ? process.argv[idx + 1] : process.cwd();
  let res;
  try { res = guard('checks').scanStagedSecrets(targetDir); }
  catch (e) {
    console.error(`secret-scan: UNKNOWN (${e.code || e.name || 'load-error'}); scanned 0 files, 0 rules`);
    process.exit(2);
  }
  if (res.status === 'cannot-decide') {
    console.error(`secret-scan: UNKNOWN (${res.reason}); scanned 0 files, ${res.rules} rules`);
    process.exit(2);
  }
  if (res.status === 'findings') {
    for (const f of res.findings) console.log(`FINDING ${f.file} (${f.rule})`);
    console.log(`secret-scan: ${res.findings.length} finding(s) in ${res.filesScanned} staged file(s) (${res.rules} rules)`);
    process.exit(1);
  }
  console.log(`secret-scan: clean (${res.filesScanned} staged file(s), ${res.rules} rules)`);
  process.exit(0);
} else if (require.main === module && process.argv.includes('--summary')) {
  // For sync-harness.ps1 (점검하기.bat). No log yet: print nothing.
  const fs = require('fs'), path = require('path');
  const files = ['guard-log.1.jsonl', 'guard-log.jsonl'].map((f) => path.join(__dirname, f)).filter((f) => fs.existsSync(f));
  const lines = files.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/));
  let local = {};
  try { local = JSON.parse(fs.readFileSync(path.join(__dirname, 'harness-local.json'), 'utf8').replace(/^﻿/, '')); } catch { }
  let summarize;
  try { ({ summarize } = guard('log')); } catch (e) {
    // The guard cannot load its own files: still report how many calls went through unchecked.
    const since = Date.now() - 7 * 864e5;
    const failed = lines.filter((l) => { try { const e = JSON.parse(l); return e.rule === 'guard-error' && Date.parse(e.time) >= since; } catch { return false; } }).length;
    console.log(`guard log: WARN the guard cannot load its files (${e.code || e.name}); it failed ${failed} times in the last 7 days and let those calls through. Reinstall the harness.`);
  }
  if (summarize && files.length) console.log(summarize(lines, new Date(), 7,
    { on: [].concat(local.on || []), off: [].concat(local.off || []) }).join('\n'));
} else if (require.main === module) {
  const host = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'claude';  // --probe may come first
  // agy treats a reply without "decision" as deny, so allow must be explicit there.
  let out = host === 'agy' ? { decision: 'allow' } : {};
  const fs = require('fs');
  const appendLog = (entry) => {
    const log = require('path').join(__dirname, 'guard-log.jsonl');
    // Size cap: past 1 MB the log becomes guard-log.1.jsonl (replacing the older one), so at most ~2 MB is kept.
    if (fs.existsSync(log) && fs.statSync(log).size > LOG_MAX) fs.renameSync(log, log.replace(/\.jsonl$/, '.1.jsonl'));
    fs.appendFileSync(log, JSON.stringify(entry) + '\n', 'utf8');
  };
  try {
    const raw = fs.readFileSync(0, 'utf8').replace(/^﻿/, '');
    if (process.argv.includes('--probe')) {
      // Log-only mode: rerun after a CLI update to re-check its PreToolUse input shape.
      const dir = require('path').join(__dirname, 'guard-probe');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(require('path').join(dir, `${host}.jsonl`), raw.trim().replace(/\r?\n/g, ' ') + '\n', 'utf8');
      process.stdout.write(JSON.stringify(out)); // agy denies on '{}'
      return;
    }
    const input = raw.trim() ? JSON.parse(raw) : null;
    const { decide } = guard('decide'), { logEntry } = guard('log');
    const here = (f) => require('path').join(__dirname, f);
    let blocks; // undefined when no harness-blocks.json (legacy install)
    try { blocks = [].concat(JSON.parse(fs.readFileSync(here('harness-blocks.json'), 'utf8').replace(/^﻿/, '')).blocks || []); }
    catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`guard-hook: harness-blocks.json unreadable, legacy rules used: ${e.message}\n`); }
    // The user's own overrides; a broken file is ignored (default protection stays) and reported.
    let off = [], on = [], allow = [], protectedFolders = [];
    try {
      const l = JSON.parse(fs.readFileSync(here('harness-local.json'), 'utf8').replace(/^﻿/, ''));
      off = [].concat(l.off || []).map(String);
      on = [].concat(l.on || []).map(String);
      if (Array.isArray(l.protectedFolders)) protectedFolders = l.protectedFolders;
      for (const s of [].concat(l.allow || [])) {
        try { allow.push(new RegExp(String(s), 'i')); } catch (e) { process.stderr.write(`guard-hook: harness-local.json allow pattern skipped: ${e.message}
`); }
      }
    } catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`guard-hook: harness-local.json unreadable, ignored: ${e.message}
`); }
    // The user's personal rules can allow default-branch pushes: the marker alone on a line, so a sentence about it does not count.
    try {
      if (fs.readFileSync(here('CLAUDE.local.md'), 'utf8').split('\n').some((l) => l.trim() === '<!-- allow default branch push -->')) off.push('main-push');
    } catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`guard-hook: CLAUDE.local.md unreadable, ignored: ${e.message}\n`); }
    const d = input ? decide(input, host, { strict: fs.existsSync(here('harness-strict.json')), blocks, off, on, allow, protectedFolders }) : null;
    if (d) {
      try { appendLog(logEntry(input, host, d)); } catch (e) { process.stderr.write(`guard-hook: log failed: ${e.message}\n`); } // never let logging change the decision
    }
    if (d && host === 'agy') out = { decision: d[0], reason: d[1] };
    else if (d) out = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: d[0], permissionDecisionReason: d[1] } };
  } catch (e) {
    process.stderr.write(`guard-hook: ${e.message}\n`);
    // Only an error kind: messages can quote the hook input (file contents, secrets). --probe never decides, so its I/O errors are not guard failures.
    const kind = e instanceof SyntaxError ? 'invalid-hook-json' : e.code === 'MODULE_NOT_FOUND' ? 'guard-file-missing' : String(e.name || 'Error');
    if (!process.argv.includes('--probe')) try { appendLog({ time: new Date().toISOString(), cli: host, tool: '', rule: 'guard-error', decision: 'allow', target: kind }); } catch { }
  }
  process.stdout.write(JSON.stringify(out));
} else {
  const { logEntry, summarize } = guard('log');
  module.exports = { decide: guard('decide').decide, logEntry, summarize, DEFAULT_OFF: guard('settings').DEFAULT_OFF };
}
