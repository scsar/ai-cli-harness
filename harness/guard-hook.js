// PreToolUse guard: enforce harness rules that text reminders alone do not.
// Usage (Claude Code): node guard-hook.js   (reads hook JSON on stdin)
// Never fails the host: on any internal error it allows the call and logs to stderr.
const CODE_EXT = 'cs|js|mjs|cjs|ts|tsx|jsx|py|json|md|shader|hlsl|cginc|txt|ya?ml|xml|uxml|uss|html?|css|ps1|psm1|sh|csv|ini|toml|cfg';
const UNITY_EXT = /\.(unity|prefab|asset|meta)$/i;

const PS_CMDLET = new RegExp(`\\b(Set-Content|Add-Content|Out-File)\\b[^|;]*?\\.(${CODE_EXT})\\b`, 'i');
const PS_REDIRECT = new RegExp(`(^|[^0-9&])>>?\\s*['"]?[^\\s'"|;]+\\.(${CODE_EXT})\\b`, 'i');
// Drop quoted strings (e.g. a search pattern "> a.txt") unless they are the redirect target itself.
const stripQuoted = (cmd) => cmd.replace(/(>>?\s*)?(["'])(?:(?!\2).)*\2/g, (m, redir) => (redir ? m : '""'));
// Nested PowerShell (powershell -Command "echo x > a.cs"): the script sits inside quotes, so check each quoted part too.
const quotedParts = (cmd) => [...cmd.matchAll(/(["'])((?:(?!\1).)*)\1/g)].map((m) => m[2]);
const PS_WRITE = {
  test: (cmd) => PS_CMDLET.test(cmd) || PS_REDIRECT.test(stripQuoted(cmd))
    || (NESTED_PS.test(cmd) && quotedParts(cmd).some((q) => PS_REDIRECT.test(stripQuoted(q)))),
};
const SED_INPLACE = /\bsed\b[^|;&]*\s(-[a-zA-Z]*i[a-zA-Z.]*|--in-place)(\s|=|$)/;
const GIT_RISKY = [
  // `+ref` in a push refspec forces that ref too.
  [/\bgit\b[^|;&]*\bpush\b[^|;&]*\s((--force(-with-lease)?|-f)(\s|=|$)|\+\S)/, 'git push --force'],
  [/\bgit\b[^|;&]*\breset\b[^|;&]*\s--hard\b/, 'git reset --hard'],
  [/\bgit\b[^|;&]*\s(--no-verify|--no-gpg-sign)\b/, 'git --no-verify / --no-gpg-sign'],
];

// Target paths of a Codex apply_patch body ("*** Add File: x", "*** Move to: y", ...).
const PATCH_PATH = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): *(.+?)\s*$/gm;
// shortcut: scans top-level string fields only, because the exact apply_patch input shape is unverified; recheck with --probe after Codex updates.
const patchPaths = (ti) => {
  const text = typeof ti === 'string' ? ti : Object.values(ti).filter((v) => typeof v === 'string').join('\n');
  return text.includes('*** Begin Patch') ? [...text.matchAll(PATCH_PATH)].map((m) => m[1]) : [];
};

// Secret files: reading one needs approval. Matched on the file name only.
const SECRET_FILE = /^(\.env(\..+)?|.+\.(pem|key)|id_(rsa|ed25519).*|credentials.*\.json|\.npmrc|\.pypirc)$/i;
const SECRET_OK = /^\.env\.(example|sample|template)$|\.pub$/i;
const isSecret = (p) => {
  const name = String(p).replace(/['"]/g, '').split(/[\\/]/).pop();
  return SECRET_FILE.test(name) && !SECRET_OK.test(name);
};
// Quoted text with spaces (e.g. a prompt passed to another CLI) is prose, not a path: drop it before scanning.
// shortcut: so a quoted secret path containing spaces is missed; fine for typical .env/key paths.
// Pair quotes left to right (a pattern that requires a space inside would pair one string's closing quote with the next one's opening quote).
const dropProse = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m) => (/\s/.test(m) ? '""' : m));
const READER = /(?:^|[\s;&|(])(?:cat|type|Get-Content|gc|more|less|head|tail)(?:\.exe)?\s+([^;&|]*)/gi;
const readsSecret = (cmd) => [...dropProse(cmd).matchAll(READER)].some((m) => m[1].split(/\s+/).some(isSecret));

// Shell commands that write, copy or move onto Unity files (reading them, e.g. cat/grep, stays allowed).
const WRITER = /(?:^|[\s;&|(])(?:cp|mv|copy|move|ren|rename|Copy-Item|Move-Item|Rename-Item|tee|Tee-Object|Set-Content|Add-Content|Out-File)(?:\.exe)?\s+([^;&|]*)/gi;
const UNITY_REDIRECT = />>?\s*['"]?[^\s'"|;&]+\.(unity|prefab|asset|meta)(?=['"\s;|&]|$)/i;
const writesUnity = (cmd) => {
  const c = dropProse(cmd);
  return UNITY_REDIRECT.test(c) || [...c.matchAll(WRITER)].some((m) => m[1].split(/\s+/).some((a) => UNITY_EXT.test(a.replace(/['"]/g, ''))));
};
// PowerShell started from another shell (Bash -> powershell -Command ...) gets the PowerShell write rules too.
// Only a real invocation counts: powershell/pwsh followed by an option, not the word in some text.
// shortcut: then a plain Bash `>` in the same command line is also denied; rare, accept until it shows up in guard-log.
const NESTED_PS = /(?:^|[\s;&|(])(?:powershell|pwsh)(?:\.exe)?\s+[-/]/i;
// Heredoc bodies (<<'EOF' ... EOF) are data written somewhere, not commands: drop them before scanning.
// shortcut: a heredoc piped into a shell (powershell -Command - <<EOF) is then not checked; rare.
const dropHeredocs = (cmd) => cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, '<<heredoc');

// Map each host's PreToolUse input to { ps, sh, cmd, writePaths, readPaths }.
// Codex runs PowerShell through a tool named "Bash"; agy's run_command shell is unknown: check both rule sets.
function normalize(input, host) {
  if (host === 'agy') {
    const tc = input.toolCall || {}, a = tc.args || {}, name = tc.name || '';
    if (name === 'run_command') return { ps: true, sh: true, cmd: dropHeredocs(String(a.CommandLine || '')) };
    const p = String(a.Path || a.TargetFile || a.AbsolutePath || '');
    if (/^read_|^view_/.test(name)) return { readPaths: [p] };
    if (/^list_|^grep|^find/.test(name)) return {};
    return { writePaths: [p] };
  }
  const tool = input.tool_name || '', ti = input.tool_input || {};
  // Codex edits files with apply_patch (as its own tool or a shell heredoc); its PreToolUse hook sees the patch text.
  const writePaths = host === 'codex' ? patchPaths(ti) : [];
  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = dropHeredocs(String(ti.command || ''));
    return { ps: tool === 'PowerShell' || host === 'codex' || NESTED_PS.test(cmd), sh: tool === 'Bash', cmd, writePaths };
  }
  if (['Edit', 'Write', 'MultiEdit'].includes(tool)) writePaths.push(String(ti.file_path || ''));
  if (tool === 'Read') return { writePaths, readPaths: [String(ti.file_path || '')] };
  return { writePaths };
}

function decide(input, host = 'claude') {
  const n = normalize(input, host);
  if (n.cmd) {
    for (const [re, name] of GIT_RISKY) {
      // only Claude has a working "ask" prompt; elsewhere the user runs it themselves
      if (re.test(n.cmd)) return [host === 'claude' ? 'ask' : 'deny', `Harness: ${name} needs explicit user approval for this specific action.`, 'git-risky'];
    }
  }
  if ((n.cmd && readsSecret(n.cmd)) || (n.readPaths || []).some(isSecret))
    return [host === 'claude' ? 'ask' : 'deny', 'Harness: reading a secret file (.env, private key, credentials) needs explicit user approval for this specific file.', 'secret-read'];
  if (n.cmd) {
    if (n.ps && PS_WRITE.test(n.cmd))
      return ['deny', 'Harness: never write code/text files through PowerShell (Set-Content/Out-File/>) - it corrupts Korean text. Use the Edit/Write tools.', 'ps-write'];
    if (n.sh && SED_INPLACE.test(n.cmd))
      return ['deny', 'Harness: no `sed -i` - it converts CRLF files to LF. Use the Edit tool (or Python with explicit binary/newline handling).', 'sed-inplace'];
  }
  if ((n.cmd && writesUnity(n.cmd)) || (n.writePaths || []).some((p) => UNITY_EXT.test(p)))
    return ['deny', 'Harness: never hand-edit .unity/.prefab/.asset/.meta files. Use unityMCP tools or an editor script.', 'unity-file'];
  return null;
}

// One guard-log line per blocked/asked call. Never file contents: target paths if known, else the command (truncated).
function logEntry(input, host, d, now = new Date()) {
  const n = normalize(input, host);
  const tool = host === 'agy' ? (input.toolCall || {}).name : input.tool_name;
  const paths = [...(n.writePaths || []), ...(n.readPaths || [])].filter(Boolean);
  const target = (paths.length ? paths.join(' ') : n.cmd || '').replace(/(\/\/)[^\s/@]+@/g, '$1***@'); // drop URL credentials
  return { time: now.toISOString(), cli: host, tool: String(tool || ''), rule: d[2], decision: d[0], target: target.slice(0, 200) };
}

const LOG_MAX = 1024 * 1024;

if (require.main === module) {
  const host = process.argv[2] || 'claude';
  // agy treats a reply without "decision" as deny, so allow must be explicit there.
  let out = host === 'agy' ? { decision: 'allow' } : {};
  try {
    const fs = require('fs');
    const raw = fs.readFileSync(0, 'utf8').replace(/^﻿/, '');
    if (process.argv.includes('--probe')) {
      // Log-only mode: rerun after a CLI update to re-check its PreToolUse input shape.
      const dir = require('path').join(__dirname, 'guard-probe');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(require('path').join(dir, `${host}.jsonl`), raw.trim().replace(/\r?\n/g, ' ') + '\n', 'utf8');
      process.stdout.write('{}');
      return;
    }
    const input = raw.trim() ? JSON.parse(raw) : null;
    const d = input ? decide(input, host) : null;
    if (d) {
      try {
        const log = require('path').join(__dirname, 'guard-log.jsonl');
        // Size cap: past 1 MB the log becomes guard-log.1.jsonl (replacing the older one), so at most ~2 MB is kept.
        if (fs.existsSync(log) && fs.statSync(log).size > LOG_MAX) fs.renameSync(log, log.replace(/\.jsonl$/, '.1.jsonl'));
        fs.appendFileSync(log, JSON.stringify(logEntry(input, host, d)) + '\n', 'utf8');
      } catch (e) { process.stderr.write(`guard-hook: log failed: ${e.message}\n`); } // never let logging change the decision
    }
    if (d && host === 'agy') out = { decision: d[0], reason: d[1] };
    else if (d) out = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: d[0], permissionDecisionReason: d[1] } };
  } catch (e) { process.stderr.write(`guard-hook: ${e.message}\n`); }
  process.stdout.write(JSON.stringify(out));
}

module.exports = { decide, logEntry };
