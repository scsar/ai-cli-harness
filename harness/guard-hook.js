// PreToolUse guard: enforce harness rules that text reminders alone do not.
// Usage (Claude Code): node guard-hook.js   (reads hook JSON on stdin)
// Never fails the host: on any internal error it allows the call and logs to stderr.
const CODE_EXT = 'cs|js|mjs|cjs|ts|tsx|jsx|py|json|md|shader|hlsl|cginc|txt|ya?ml|xml|uxml|uss|html?|css|s[ac]ss|less|ps1|psm1|psd1|sh|bat|cmd|csv|ini|toml|cfg|conf|properties|gradle|sql|c|cc|cpp|h|hpp|java|kt|go|rs|rb|php|swift|lua|vue|svelte';
// Text files without a code extension: dotfiles (.gitignore, .env.local) and well-known extension-less names.
const CODE_NAMES = '\\.[a-z][\\w-]*|\\.env\\.[\\w.-]+|dockerfile|makefile|jenkinsfile|gemfile|rakefile|procfile|license|readme|changelog';
const CODE_TARGET = `(?:\\.(?:${CODE_EXT})\\b|[\\s\\\\/'"=:>](?:${CODE_NAMES})(?=$|[\\s'"|;&),]))`;
const UNITY_EXT = /\.(unity|prefab|asset|meta)$/i;

// Command position only, so a search pattern like -Pattern 'Set-Content a.cs' is not a write.
const PS_CMDLET = new RegExp(`(?:^|[;&|({])\\s*(Set-Content|Add-Content|Out-File)\\b[^|;]*?${CODE_TARGET}`, 'im');
const PS_REDIRECT = new RegExp(`(^|[^0-9&])>>?\\s*['"]?[^\\s'"|;]*${CODE_TARGET}`, 'i');
// Drop quoted strings (e.g. a search pattern "> a.txt") unless they are the redirect target itself.
const stripQuoted = (cmd) => cmd.replace(/((?:<|>>?)\s*)?(["'])(?:(?!\2).)*\2/g, (m, redir) => (redir ? m : '""'));
// Nested PowerShell (powershell -Command "echo x > a.cs"): the script sits inside quotes, so check each quoted part too.
const quotedParts = (cmd) => [...cmd.matchAll(/(["'])((?:(?!\1).)*)\1/g)].map((m) => m[2]);
const PS_WRITE = {
  test: (cmd) => PS_CMDLET.test(cmd) || PS_REDIRECT.test(stripQuoted(cmd))
    || (NESTED_PS.test(dropProse(cmd)) && quotedParts(cmd).some((q) => PS_CMDLET.test(q) || PS_REDIRECT.test(stripQuoted(q)))),
};
// sed in command position (also after xargs/sudo/env or find -exec), so `rg sed -i README.md` is a search.
const SED_INPLACE = /(?:^|[;&|(]|-exec)\s*(?:(?:xargs|sudo|env|command)\s+(?:-\S+\s+)*)?sed(?:\.exe)?(?:\s[^|;&\n]*?)?\s(-[a-zA-Z]*i[a-zA-Z.]*|--in-place)(\s|=|$)/m;
const GIT_RISKY = [
  // `+ref` in a push refspec forces that ref too (also when quoted: "+main").
  // [^|;&\n]: stay inside one command; the next line is another command.
  [/\bgit\b[^|;&\n]*\bpush\b[^|;&\n]*\s((--force(-with-lease)?|-f)(\s|=|$)|['"]?\+\S)/m, 'git push --force'],
  [/\bgit\b[^|;&\n]*\breset\b[^|;&\n]*\s--hard\b/, 'git reset --hard'],
  [/\bgit\b[^|;&\n]*\s(--no-verify|--no-gpg-sign)\b/, 'git --no-verify / --no-gpg-sign'],
];

// Target paths of a Codex apply_patch body ("*** Add File: x", "*** Move to: y", ...).
const PATCH_PATH = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): *(.+?)\s*$/gm;
// The exact apply_patch input shape is unverified, so every string at any depth is scanned (nested objects, argv arrays).
const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const patchPaths = (ti) => strings(ti).filter((s) => s.includes('*** Begin Patch')).flatMap((s) => [...s.matchAll(PATCH_PATH)].map((m) => m[1]));

// Secret files: reading one needs approval. Matched on the file name only.
const SECRET_FILE = /^(\.env(\..+)?|.+\.(pem|key)|id_(rsa|ed25519).*|credentials.*\.json|\.npmrc|\.pypirc)$/i;
const SECRET_OK = /^\.env\.(example|sample|template)$|\.pub$/i;
const isSecret = (p) => {
  const name = String(p).replace(/['"]/g, '').split(/[\\/]/).pop();
  return SECRET_FILE.test(name) && !SECRET_OK.test(name);
};
// Quoted text with spaces (e.g. a prompt passed to another CLI) is prose, not a path: drop it before scanning.
// Pair quotes left to right (a pattern that requires a space inside would pair one string's closing quote with the next one's opening quote).
const dropProse = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m) => (/\s/.test(m) ? '""' : m));
// For secret reads: keep quoted text but glue its spaces, so "my dir/.env" stays one argument and a reader inside quoted prose is no command.
const glueQuoted = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m) => m.replace(/\s/g, '\0'));
const READER = /(?:^|[\s;&|(])(cat|type|Get-Content|gc|more|less|head|tail|sort|grep|egrep|fgrep|rg|findstr|Select-String|sls|awk|sed)(?:\.exe)?\s+([^;&|]*)/gi;
const SEARCH = /^(grep|egrep|fgrep|rg|findstr|awk|sed)$/i;
// Search tools: the pattern (first plain argument, or the value of -e/-g/-Pattern ...) is not a file.
const readArgs = (tool, args) => {
  const t = args.split(/\s+/).filter(Boolean), out = [];
  const search = SEARCH.test(tool);
  let skipFirst = search && !t.some((a) => /^(-e|-f|--regexp|--file)$/.test(a));
  for (let i = 0; i < t.length; i++) {
    if ((search && /^(-e|-f|-g|--regexp|--file|--glob|--iglob)$/.test(t[i])) || /^-(Pattern|Include|Exclude|Filter)$/i.test(t[i])) { i++; continue; }
    if (skipFirst && !t[i].startsWith('-')) { skipFirst = false; continue; }
    out.push(t[i]);
  }
  return out;
};
const INPUT_REDIRECT = /(?<!<)<(?!<)\s*['"]?([^\s'"|;&<>]+)/g; // node app.js < .env (not <<< or <<EOF)
const readsSecret = (c) => [...c.matchAll(READER)].some((m) => readArgs(m[1], m[2]).some(isSecret))
  || [...stripQuoted(c).matchAll(INPUT_REDIRECT)].some((m) => isSecret(m[1]));
// Scripts handed to a nested shell (bash -c "...", powershell -Command "...") are commands, not prose.
const NESTED_SHELL = /(?:^|[\s;&|(])(?:bash|sh|zsh|powershell|pwsh|cmd)(?:\.exe)?\s+[-/]/i;
// Test the command without quoted prose, plus each quoted part when a nested shell runs it.
// shortcut: quoted positional args after the script (bash -c '...' -- 'cat .env') are checked as scripts too; rare, ask only.
const scan = (cmd, test, drop = dropProse) => test(drop(cmd))
  || (NESTED_SHELL.test(drop(cmd)) && quotedParts(cmd).some((q) => test(dropComments(q))));
// For write checks: a quoted string with spaces that starts like a path ("C:/Users/John Doe/...", "~/...") is kept.
// shortcut: a quoted relative path with spaces ("My Project/Assets/A.unity") is still dropped as prose.
const PATHLIKE = /^["'](?:[A-Za-z]:[\\/]|[~$%]|\.{0,2}[\\/])/;
const dropProseKeepPaths = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m) => (/\s/.test(m) && !PATHLIKE.test(m) ? '""' : m));
// Shell words with quotes removed; a quoted word may contain spaces.
const words = (s) => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

// Shell commands that write, copy or move onto Unity files (reading them, e.g. cat/grep, stays allowed).
// [^;&|\n]: one command per line, so a `cat` on the next line is not an argument.
const WRITER = /(?:^|[\s;&|(])(?:cp|mv|copy|move|ren|rename|Copy-Item|Move-Item|Rename-Item|tee|Tee-Object|Set-Content|Add-Content|Out-File)(?:\.exe)?\s+([^;&|\n]*)/gi;
const REDIRECT_TARGET = />>?\s*(?:"([^"]+)"|'([^']+)'|([^\s'"|;&]+))/g;
const DELETER = /(?:^|[\s;&|(])(?:rm|rmdir|del|erase|Remove-Item|ri|Clear-Content|clc)(?:\.exe)?\s+([^;&|\n]*)/gi;
// stripQuoted: a quoted literal ('a>Main.unity') is not a redirect; a quoted redirect target still is.
// Copy commands write only to their last argument, so copying a file out as a backup is fine.
const COPY_ONLY = /^(?:cp|copy|Copy-Item)(?:\.exe)?$/i;
// Paths a shell command writes, moves onto or (withDelete) deletes or empties.
const writeTargets = (c, withDelete = false) => {
  const out = [...stripQuoted(c).matchAll(REDIRECT_TARGET)].map((m) => m[1] ?? m[2] ?? m[3]);
  for (const m of c.matchAll(WRITER)) {
    const args = words(m[1]);
    const tool = m[0].trim().split(/\s+/)[0].replace(/^[;&|(]/, '');
    const dest = args.findIndex((a) => /^-Destination(?::|$)/i.test(a));  // -Destination x or -Destination:x
    const destArg = dest < 0 ? null : /:/.test(args[dest]) ? args[dest].replace(/^-Destination:/i, '') : args[dest + 1];
    out.push(...(!COPY_ONLY.test(tool) ? args : dest >= 0 ? [destArg] : args.filter((a) => !a.startsWith('-')).slice(-1)));
  }
  if (withDelete) for (const m of c.matchAll(DELETER)) out.push(...words(m[1]).filter((a) => !a.startsWith('-')));
  return out.filter(Boolean);
};
const writesUnity = (c) => writeTargets(c).some((a) => UNITY_EXT.test(a));

// Harness files: editing them can switch the guard or the rules off. Hook configs anywhere (a project's
// .claude/settings.json can set disableAllHooks); harness scripts and built rules only under a user home.
// CLAUDE.local.md (personal rules) and the repo's harness/ sources stay editable.
// shortcut: relative paths from the home folder (.claude/guard-hook.js) and writes by node/python are not seen; not a sandbox.
const HOOK_CONFIG = /(?:^|\/)\.claude\/settings(?:\.local)?\.json$|(?:^|\/)\.codex\/(?:hooks\.json|config\.toml)$|(?:^|\/)\.gemini\/(?:config\/hooks\.json|antigravity-cli\/settings\.json)$/i;
const HOME = String.raw`(?:^(?:~|\$\{?home\}?|\$\{?env:userprofile\}?|\$\{?userprofile\}?|%userprofile%)|\/users\/[^/]+)\/`;
const HOME_FILE = new RegExp(HOME + String.raw`(?:\.claude\/(?:guard-hook\.js|harness-reminder\.(?:js|md)|harness-(?:blocks|strict|local)\.json|claude(?:\.base)?\.md|sync-harness\.ps1|check-codex-hooks\.js)|\.codex\/agents\.md|\.gemini\/gemini\.md)$`, 'i');
// The whole folder (rm -rf ~/.claude, mv ~/.codex ...) or a hook folder.
const HOME_DIR = new RegExp(HOME + String.raw`(?:\.claude|\.codex|\.gemini|\.gemini\/config)\/?$`, 'i');
// Running the user's guard switch (guard-settings.ps1 / 안전장치-설정하기.bat) is the user's call, never the agent's.
// Only an invocation counts (start of a command, -File, &, cmd /c, start); reading or searching the file is fine.
const RUNS_GUARD_SWITCH = /(?:^|[;&|(]|-File\s+|&\s*|\/c\s+|\bstart\s+)\s*["']?[^\s;&|"']*(?:guard-settings\.ps1|안전장치-설정하기\.bat)/im;
const isHarnessFile = (p) => {
  const n = String(p).replace(/['"]/g, '').replace(/\\/g, '/');
  return HOOK_CONFIG.test(n) || HOME_FILE.test(n) || HOME_DIR.test(n);
};
// PowerShell started from another shell (Bash -> powershell -Command ...) gets the PowerShell write rules too.
// Only a real invocation counts: powershell/pwsh followed by an option, not the word in some text.
// shortcut: then a plain Bash `>` in the same command line is also denied; rare, accept until it shows up in guard-log.
const NESTED_PS = /(?:^|[\s;&|(])(?:powershell|pwsh)(?:\.exe)?\s+[-/]/i;
// Heredoc bodies (<<'EOF' ... EOF) are data written somewhere, not commands: drop them before scanning.
// shortcut: a heredoc piped into a shell (powershell -Command - <<EOF) is then not checked; rare.
const dropHeredocs = (cmd) => cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, '<<heredoc');
// ` # ...` comments (Bash and PowerShell) are not run; a # inside quotes is kept.
const dropComments = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1|(^|[ \t])#[^\n]*/gm, (m, q, pre) => (q ? m : pre));
const clean = (cmd) => dropComments(dropHeredocs(String(cmd || '')));

// Map each host's PreToolUse input to { ps, cmd, writePaths, readPaths }.
// Codex runs PowerShell through a tool named "Bash"; agy's run_command shell is unknown: check the PowerShell rules too.
function normalize(input, host) {
  if (host === 'agy') {
    const tc = input.toolCall || {}, a = tc.args || {}, name = tc.name || '';
    if (name === 'run_command') return { ps: true, cmd: clean(a.CommandLine) };
    const p = String(a.Path || a.TargetFile || a.AbsolutePath || '');
    if (/^read_|^view_/.test(name)) return { readPaths: [p] };
    // Only file-writing tools: MCP tools (e.g. unityMCP, which the unity rules ask for) pass a Path without hand-editing it.
    // shortcut: an unknown agy write tool without these words is not checked; recheck names with --probe after agy updates.
    if (/write|replace|edit|create|delete|move|rename/i.test(name) && !/mcp/i.test(name)) return { writePaths: [p] };
    return {};
  }
  const tool = input.tool_name || '', ti = input.tool_input || {};
  // Codex edits files with apply_patch (as its own tool or a shell heredoc); its PreToolUse hook sees the patch text.
  const writePaths = host === 'codex' ? patchPaths(ti) : [];
  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = clean(ti.command);
    return { ps: tool === 'PowerShell' || host === 'codex' || NESTED_PS.test(dropProse(cmd)), cmd, writePaths };
  }
  if (['Edit', 'Write', 'MultiEdit'].includes(tool)) writePaths.push(String(ti.file_path || ''));
  if (tool === 'Read') return { writePaths, readPaths: [String(ti.file_path || '')] };
  if (tool === 'Grep') return { writePaths, readPaths: [String(ti.path || '')] };
  return { writePaths };
}

// Claude permission modes in which an "ask" is approved without showing the user a prompt (auto mode's classifier,
// or no prompts at all): there an ask protects nothing, so it becomes a deny.
const NO_PROMPT_MODES = new Set(['auto', 'dontAsk', 'bypassPermissions']);

// office block: Office/HWP/PDF files are binary (zip or OLE); a text edit tool writing one always corrupts it.
const OFFICE_BINARY = /\.(xlsx|xlsm|xls|docx|doc|pptx|ppt|hwp|hwpx|pdf)$/i;
// web block: commands that wipe a database or schema (Replit 2025: an agent ran these on a live DB).
const DB_RESET = /\b(?:prisma\s+(?:migrate\s+reset|db\s+push\b[^|;&\n]*--(?:force-reset|accept-data-loss))|supabase\s+db\s+reset|drizzle-kit\s+push\b[^|;&\n]*--force|(?:manage\.py|django-admin)\s+(?:flush|reset_db)|(?:rails|rake)\s+db:(?:drop|reset)|alembic\s+downgrade\s+base|dropdb)\b/i;
const SQL_WIPE = /\b(?:DROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE\s+TABLE)\b/i;
// SQL is passed quoted (psql -c "DROP TABLE x"), so quoted parts are checked when a database client runs;
// `grep "DROP TABLE" migrations/` has no client, so it stays a search.
const DB_CLIENT = /(?:^|[\s;&|(])(?:psql|mysql|mariadb|sqlite3|sqlcmd|mongosh|duckdb|clickhouse-client)(?:\.exe)?\b/i;
const dbWipe = (c) => DB_RESET.test(dropProse(c)) || SQL_WIPE.test(dropProse(c))
  || (DB_CLIENT.test(dropProse(c)) && quotedParts(c).some((q) => SQL_WIPE.test(q)));
// web block: production deploys and package publishing are outward and hard to undo. A --dry-run is fine.
const DEPLOY = /\b(?:vercel\b[^|;&\n]*\s--prod\b|netlify\s+deploy\b[^|;&\n]*\s--prod\b|wrangler\s+(?:deploy|publish)\b|fly(?:ctl)?\s+deploy\b|firebase\s+deploy\b|(?:npm|pnpm|yarn)\s+publish\b|terraform\s+(?:apply|destroy)\b|(?:cdk|serverless|sls)\s+deploy\b)(?![^|;&\n]*--dry-run)/i;

// Block rules run only for the domain blocks the user installed (harness-blocks.json next to this script).
// No file (installed before blocks existed) = unity stays on, as it always was.
const blockOn = (opts, name) => !Array.isArray(opts.blocks) ? name === 'unity' : opts.blocks.includes(name);

// opts.strict: install -Strict (harness-strict.json next to this script) means no approval path at all.
// opts.blocks: installed domain blocks; undefined = legacy install.
function decide(input, host = 'claude', opts = {}) {
  const n = normalize(input, host);
  // only Claude has a working "ask" prompt; elsewhere the user runs it themselves
  const prompt = host === 'claude' && !opts.strict && !NO_PROMPT_MODES.has(input.permission_mode);
  const ask = prompt ? 'ask' : 'deny';
  const self = prompt ? '' : ' No approval prompt is available here: if the user wants it, they run it themselves.';
  // harness-local.json (the user's own file): rules turned off, and commands or paths always allowed.
  const on = (rule) => !(opts.off || []).includes(rule);
  const targets = [n.cmd, ...(n.writePaths || []), ...(n.readPaths || [])].filter(Boolean);
  if ((opts.allow || []).some((re) => targets.some((s) => re.test(s)))) return null;
  // Hard denies first: an approval for one part of a command must not let a forbidden part through.
  if (n.cmd) {
    if (on('ps-write') && n.ps && PS_WRITE.test(n.cmd))
      return ['deny', 'Harness: never write code/text files through PowerShell (Set-Content/Out-File/>) - it corrupts Korean text (PowerShell 5.1 > writes UTF-16). Use the Edit/Write tools, or run the program through cmd so the bytes stay as they are: cmd /c "python gen.py > out.csv".', 'ps-write'];
    // every shell: Git's sed is on PATH for PowerShell too
    if (on('sed-inplace') && scan(n.cmd, (c) => SED_INPLACE.test(c)))
      return ['deny', 'Harness: no `sed -i` - it converts CRLF files to LF. Use the Edit tool (or Python with explicit binary/newline handling).', 'sed-inplace'];
  }
  if (on('office-binary') && blockOn(opts, 'office') && (n.writePaths || []).some((p) => OFFICE_BINARY.test(p)))
    return ['deny', 'Harness: Office/HWP/PDF files are binary; a text edit corrupts them. Write a script (e.g. python-docx, openpyxl) that saves a new copy.', 'office-binary'];
  if (on('unity-file') && blockOn(opts, 'unity') && ((n.cmd && scan(n.cmd, writesUnity, dropProseKeepPaths)) || (n.writePaths || []).some((p) => UNITY_EXT.test(p))))
    return ['deny', 'Harness: never hand-edit .unity/.prefab/.asset/.meta files. Use unityMCP tools or an editor script.', 'unity-file'];
  if (on('git-risky') && n.cmd) {
    for (const [re, name] of GIT_RISKY) {
      if (scan(n.cmd, (c) => re.test(c))) return [ask, `Harness: ${name} needs explicit user approval for this specific action.${self}`, 'git-risky'];
    }
  }
  if (on('harness-self') && ((n.writePaths || []).some(isHarnessFile) || (n.cmd && scan(n.cmd, (c) => writeTargets(c, true).some(isHarnessFile) || RUNS_GUARD_SWITCH.test(c), dropProseKeepPaths))))
    return [ask, `Harness: this file keeps the harness hooks and rules working. Changing it needs explicit user approval for this specific file; personal rules go in ~/.claude/CLAUDE.local.md, settings changes through the installer.${self}`, 'harness-self'];
  if (blockOn(opts, 'web') && n.cmd) {
    if (on('db-destructive') && (dbWipe(n.cmd) || scan(n.cmd, dbWipe)))
      return [ask, `Harness: this command can wipe a database. Print which database it targets and get explicit user approval for this specific command.${self}`, 'db-destructive'];
    if (on('deploy') && scan(n.cmd, (c) => DEPLOY.test(c)))
      return [ask, `Harness: production deploy or package publish needs explicit user approval for this specific command.${self}`, 'deploy'];
  }
  if (on('secret-read') && ((n.cmd && scan(n.cmd, readsSecret, glueQuoted)) || (n.readPaths || []).some(isSecret)))
    return [ask, `Harness: reading a secret file (.env, private key, credentials) needs explicit user approval for this specific file.${self}`, 'secret-read'];
  return null;
}

// Secret values a command may carry inline; masked before the guard log keeps any command text.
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
function summarize(lines, now = new Date(), days = 7) {
  const since = now.getTime() - days * 864e5, groups = new Map();
  let total = 0;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e || !(Date.parse(e.time) >= since)) continue;
    total++;
    const key = `${e.rule} ${e.decision}`;
    const g = groups.get(key) || { rule: e.rule, decision: e.decision, n: 0, cli: {} };
    g.n++; g.cli[e.cli] = (g.cli[e.cli] || 0) + 1;
    groups.set(key, g);
  }
  if (!total) return [`guard log (last ${days} days): nothing blocked`];
  const top = [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  return [`guard log (last ${days} days): ${total} blocked or asked`, ...top.map((g) =>
    `  ${String(g.rule).padEnd(12)} ${String(g.decision).padEnd(5)} ${String(g.n).padStart(3)}  (${Object.entries(g.cli).map(([c, n]) => `${c} ${n}`).join(', ')})`)];
}

if (require.main === module && process.argv.includes('--summary')) {
  // For sync-harness.ps1 (점검하기.bat). No log yet: print nothing.
  const fs = require('fs'), path = require('path');
  const files = ['guard-log.1.jsonl', 'guard-log.jsonl'].map((f) => path.join(__dirname, f)).filter((f) => fs.existsSync(f));
  if (files.length) console.log(summarize(files.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/))).join('\n'));
} else if (require.main === module) {
  const host = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'claude';  // --probe may come first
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
      process.stdout.write(JSON.stringify(out)); // agy denies on '{}'
      return;
    }
    const input = raw.trim() ? JSON.parse(raw) : null;
    const here = (f) => require('path').join(__dirname, f);
    let blocks; // undefined when no harness-blocks.json (legacy install)
    try { blocks = [].concat(JSON.parse(fs.readFileSync(here('harness-blocks.json'), 'utf8').replace(/^﻿/, '')).blocks || []); }
    catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`guard-hook: harness-blocks.json unreadable, legacy rules used: ${e.message}\n`); }
    // The user's own overrides; a broken file is ignored (default protection stays) and reported.
    let off = [], allow = [];
    try {
      const l = JSON.parse(fs.readFileSync(here('harness-local.json'), 'utf8').replace(/^﻿/, ''));
      off = [].concat(l.off || []).map(String);
      for (const s of [].concat(l.allow || [])) {
        try { allow.push(new RegExp(String(s), 'i')); } catch (e) { process.stderr.write(`guard-hook: harness-local.json allow pattern skipped: ${e.message}
`); }
      }
    } catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`guard-hook: harness-local.json unreadable, ignored: ${e.message}
`); }
    const d = input ? decide(input, host, { strict: fs.existsSync(here('harness-strict.json')), blocks, off, allow }) : null;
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

module.exports = { decide, logEntry, summarize };
