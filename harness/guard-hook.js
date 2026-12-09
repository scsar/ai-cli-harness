// PreToolUse guard: enforce harness rules that text reminders alone do not.
// Usage (Claude Code): node guard-hook.js   (reads hook JSON on stdin)
// Never fails the host: on any internal error it allows the call and logs to stderr.
const CODE_EXT = 'cs|js|mjs|cjs|ts|tsx|jsx|py|json|md|shader|hlsl|cginc|txt|ya?ml|xml|uxml|uss|html?|css|s[ac]ss|less|ps1|psm1|psd1|sh|bat|cmd|csv|ini|toml|cfg|conf|properties|gradle|sql|c|cc|cpp|h|hpp|java|kt|go|rs|rb|php|swift|lua|vue|svelte';
// Text files without a code extension: dotfiles (.gitignore, .env.local) and well-known extension-less names.
const CODE_NAMES = '\\.[a-z][\\w-]*|\\.env\\.[\\w.-]+|dockerfile|makefile|jenkinsfile|gemfile|rakefile|procfile|license|readme|changelog';
const CODE_TARGET = `(?:\\.(?:${CODE_EXT})\\b|[\\s\\\\/'"=:>](?:${CODE_NAMES})(?=$|[\\s'"|;&),]))`;
const UNITY_EXT = /\.(unity|prefab|asset|meta)$/i;

// Command position only, so a search pattern like -Pattern 'Set-Content a.cs' is not a write.
const PS_CMDLET = new RegExp(`(?:^|[;&|({])\\s*(Set-Content|Add-Content|Out-File|sc|ac)(?![\\w.-])[^|;]*?${CODE_TARGET}`, 'im');
const PS_REDIRECT = new RegExp(`(^|[^0-9&]|\\s1)>>?\\s*['"]?[^\\s'"|;]*${CODE_TARGET}`, 'i');
// Drop quoted strings (e.g. a search pattern "> a.txt") unless they are the redirect target itself.
const stripQuoted = (cmd) => cmd.replace(/((?:<|>>?)\s*)?(["'])(?:(?!\2).)*\2/g, (m, redir) => (redir ? m : '""'));
// Nested PowerShell (powershell -Command "echo x > a.cs"): the script sits inside quotes, so check each quoted part too.
const quotedParts = (cmd) => [...cmd.matchAll(/(["'])((?:(?!\1)[\s\S])*)\1/g)].map((m) => m[2]);
const PS_WRITE = {
  test: (cmd) => PS_CMDLET.test(cmd) || PS_REDIRECT.test(stripQuoted(cmd))
    || (NESTED_PS.test(dropProse(cmd)) && quotedParts(cmd).some((q) => PS_CMDLET.test(q) || PS_REDIRECT.test(stripQuoted(q)))),
};
// sed in command position (also after xargs/sudo/env or find -exec), so `rg sed -i README.md` is a search.
const SED_INPLACE = /(?:^|[;&|(]|-exec)\s*(?:(?:xargs|sudo|env|command)(?:\.exe)?\s+(?:-\S+\s+)*)?sed(?:\.exe)?(?:\s[^|;&\n]*?)?\s(-[a-zA-Z]*i[a-zA-Z.]*|--in-place)(\s|=|$|['"])/m;
const GIT_RISKY = [
  // `+ref` in a push refspec forces that ref too (also when quoted: "+main").
  // [^|;&\n]: stay inside one command; the next line is another command.
  // -f may sit in a short-flag cluster (-uf); the shell drops quotes around a flag ('--force').
  [/\bgit\b[^|;&\n]*\bpush\b[^|;&\n]*\s['"]?((--force(-with-lease)?|-[a-zA-Z]*f[a-zA-Z]*)['"]?(\s|=|$)|\+\S)/m, 'git push --force'],
  // --mirror force-updates and deletes every remote ref.
  [/\bgit(?:\.exe)?(?:\s+(?:-[Cc]\s+\S+|-\S+))*\s+push\b[^|;&\n]*\s--mirror\b/, 'git push --mirror'],
  [/\bgit\b[^|;&\n]*\breset\b[^|;&\n]*\s--hard\b/, 'git reset --hard'],
  [/\bgit\b[^|;&\n]*\s(--no-verify|--no-gpg-sign)\b/, 'git --no-verify / --no-gpg-sign'],
  // git commit -n is --no-verify.
  [/\bgit\b[^|;&\n]*\bcommit\b[^|;&\n]*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/m, 'git --no-verify / --no-gpg-sign'],
];

// Target paths of a Codex apply_patch body ("*** Add File: x", "*** Move to: y", ...).
const PATCH_PATH = /^\*\*\* ((?:Add|Update|Delete) File|Move to): *(.+?)\s*$/gm;
// The exact apply_patch input shape is unverified, so every string at any depth is scanned (nested objects, argv arrays).
const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const patchPaths = (ti, operations) => strings(ti).filter((s) => s.includes('*** Begin Patch'))
  .flatMap((s) => [...s.matchAll(PATCH_PATH)].filter((m) => !operations || operations.includes(m[1])).map((m) => m[2]));
// Update File applies hunks to the current text; Add File and Move to replace whatever file is already there.
const PATCH_REPLACES = ['Add File', 'Move to'];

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
const READER = /(?:^|[\s;&|(])(cat|type|Get-Content|gc|more|less|head|tail|sort|grep|egrep|fgrep|rg|findstr|Select-String|sls|awk|sed)(?:\.exe)?\s+([^;&|\r\n]*)/gi;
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
// Line continuations (bash \, PowerShell `) keep the reader's arguments on one logical line.
const readsSecret = (c) => [...c.replace(/[\\`]\r?\n/g, ' ').matchAll(READER)].some((m) => readArgs(m[1], m[2]).some((a) => isSecret(a.replace(/[)'"]+$/, '')))) // (cat .env) in a quoted script
  || [...stripQuoted(c).matchAll(INPUT_REDIRECT)].some((m) => isSecret(m[1]))
  || [...c.matchAll(COPIER)].some((m) => copySources(m[1]).some(isSecret));
// Copying a secret file reads it; the destination (cp .env.example .env) is not read.
// Command position only: `echo cp .env out.txt` copies nothing.
const COPIER = /(?:^|[;&|(\n])\s*(?:cp|copy|cpi|Copy-Item)(?:\.exe)?\s+([^;&|\r\n]*)/gi;
const copySources = (body) => {
  const t = words(body.replace(/(?:^|\s)\d*>>?\s*\S+/g, ' ')), out = []; // redirects (2>/dev/null) are no arguments
  let dest = false;
  for (let i = 0; i < t.length; i++) {
    // -Destination (PowerShell) and -t/--target-directory (GNU cp) name the target; the rest are sources.
    if (/^(?:-Destination|--target-directory)(?:[:=]|$)/i.test(t[i]) || t[i] === '-t') { dest = true; if (!/[:=]/.test(t[i])) i++; continue; }
    const a = t[i].replace(/^-(?:Path|LiteralPath):/i, '');
    if (!a.startsWith('-')) out.push(a);
  }
  return dest ? out : out.slice(0, -1);
};
// Scripts handed to a nested shell (bash -c "...", powershell -Command "...") are commands, not prose.
const NESTED_SHELL = /(?:^|[\s;&|(])(?:bash|sh|zsh|powershell|pwsh|cmd)(?:\.exe)?\s+[-/]/i;
// Test the command without quoted prose, plus each quoted part when a nested shell runs it.
// shortcut: quoted positional args after the script (bash -c '...' -- 'cat .env') are checked as scripts too; rare, ask only.
const scan = (cmd, test, drop = dropProse) => test(drop(cmd))
  || (NESTED_SHELL.test(drop(cmd)) && quotedParts(cmd).some((q) => test(inner(q)) || scanNested(inner(q), test, drop)));
// Shells nested deeper (bash -c 'sh -c "rm -rf ~"'): only their own quoted parts, a few levels at most.
const scanNested = (cmd, test, drop, depth = 3) => depth > 0 && NESTED_SHELL.test(drop(cmd))
  && quotedParts(cmd).some((q) => test(inner(q)) || scanNested(inner(q), test, drop, depth - 1));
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
// Paths a shell command writes, moves onto or (withDelete) deletes or empties.
const writeTargets = (c, withDelete = false) => {
  const out = [...stripQuoted(c).matchAll(REDIRECT_TARGET)].map((m) => m[1] ?? m[2] ?? m[3]);
  for (const m of c.matchAll(WRITER)) {
    const tool = m[0].trim().split(/\s+/)[0].replace(/^[;&|(]/, '').replace(/\.exe$/i, '');
    // Copying an asset out as a backup is fine. PowerShell also aliases Copy-Item to cp and copy.
    if (/^(?:cp|Copy-Item|Move-Item)$/i.test(tool)) {
      const parser = /^cp$/i.test(tool) && /\s-(?:Path|LiteralPath|Destination)(?=[: \t])/i.test(' ' + m[1]) ? 'Copy-Item' : tool;
      const { sources, dest } = copyArgs(parser, m[1]);
      if (/^Move-Item$/i.test(tool)) out.push(...sources);
      out.push(dest);
    } else if (/^copy$/i.test(tool)) {
      const args = words(m[1]);
      out.push(fileArgument(args, /^-Destination(?::|$)/i) ?? args.filter(arg => !arg.startsWith('-')).at(-1));
    } else out.push(...words(m[1]));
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
// Starting the app or guard switch needs the same approval as editing the protected settings.
// Only an invocation counts (start of a command, -File, &, cmd /c, start); reading or searching the file is fine.
const USER_SETTINGS_ENTRY = String.raw`(?:guard-settings\.ps1|안전장치-설정하기\.bat|harness-manager\.ps1|AI-CLI-Harness\.exe)`;
const RUNS_GUARD_SWITCH = new RegExp(String.raw`(?:^|[;&|(]|-File\s+|&\s*|\/c\s+|\bstart\s+|\bStart-Process\s+(?:-FilePath\s+)?)\s*` +
  String.raw`(?:"[^"\r\n]*${USER_SETTINGS_ENTRY}"|'[^'\r\n]*${USER_SETTINGS_ENTRY}'|[^\s;&|"']*${USER_SETTINGS_ENTRY}(?=\s|[;&|)]|$))`, 'im');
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
// `git push --force;` and `(rm -rf ~)`: an operator glued to the last word still ends it. 2>&1 and >| stay whole.
// A closing ) ends a command like ; so it is never read as the last argument (a copy target, a path).
// Quoted text (python -c "f('a.csv')") is left as is.
const splitOps = (cmd) => cmd.replace(/(["'])(?:(?!\1)[\s\S])*\1|([^\s<>&|)])(?=[;|&])|\)/g, (m, q, ch) => (q ? m : ch ? `${ch} ` : ' ;'));
// Line continuations (bash \, PowerShell `) join one command; without this `rm -rf \<newline>~` hides the path.
const joinLines = (cmd) => cmd.replace(/[\\`]\r?\n/g, ' ');
// The shell drops quotes around a flag: git reset '--hard' is --hard.
// Not a message value: git commit -m "-n" commits the text -n.
const unquoteFlags = (cmd) => cmd.replace(/(?<!(?:^|\s)(?:-[a-zA-Z]*m|--message))(\s)(["'])(-[\w.=-]*)\2(?=[\s;&|)]|$|['"])/g, '$1$3');
// Command words: `LC_ALL=C rm -rf ~` runs rm, and Windows finds GIT or Sed as git and sed.
const CMD_START = /((?:^|[;&|(\n])\s*)((?:[A-Za-z_]\w*=(?:'[^']*'|"[^"]*"|[^\s;&|'"]*)\s+)*)([^\s;&|'"(]+)/g;
const commandWords = (cmd) => cmd.replace(CMD_START, (m, pre, env, word) => pre + (/^[a-z]+(?:\.exe)?$/i.test(word) ? word.toLowerCase() : word));
const normalizeCmd = (cmd) => splitOps(commandWords(unquoteFlags(joinLines(cmd))));
// harness-local.json "allow" patterns were written against this text; the normalized form is for rule checks only.
const allowText = (cmd) => dropComments(dropHeredocs(String(cmd || '')));
const clean = (cmd) => normalizeCmd(allowText(cmd));
// A script inside a nested shell's quotes gets the same treatment.
// Its quoted -m/--message value is message text, as at the top level (where quoted prose is dropped).
const MESSAGE_VALUE = /((?:^|\s)(?:-[a-zA-Z]*m|--message)(?:\s+|=))(["'])(?:(?!\2)[\s\S])*\2/g;
// A value with $( or ` runs a command, so it stays.
const inner = (q) => normalizeCmd(dropComments(q).replace(MESSAGE_VALUE, (m, pre) => (/[$`]/.test(m.slice(pre.length)) ? m : `${pre}""`)));

// Map each host's PreToolUse input to { ps, cmd, writePaths, readPaths }.
// Codex runs PowerShell through a tool named "Bash"; agy's run_command shell is unknown: check the PowerShell rules too.
function normalize(input, host) {
  if (host === 'agy') {
    const tc = input.toolCall || {}, a = tc.args || {}, name = tc.name || '';
    if (name === 'run_command') return { ps: true, cmd: clean(a.CommandLine), allowCmd: allowText(a.CommandLine) };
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
    return { ps: tool === 'PowerShell' || host === 'codex' || NESTED_PS.test(dropProse(cmd)), cmd, allowCmd: allowText(ti.command), writePaths };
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
// Match command positions so a path mentioned in a log or search stays harmless.
function deletesRoot(command, input) {
  const remove = /(?:^|[;&|(\n])\s*(?:rm|rd|rmdir|del|erase|ri|Remove-Item)(?:\.exe)?\s+([^;&|\n]+)/gi;
  const path = require('path').win32;
  const home = require('os').homedir();
  const cwd = input.tool_input?.workdir || input.toolCall?.args?.Cwd || input.cwd || process.cwd();
  const normalizePath = p => path.resolve(cwd, p).replace(/[\\]+$/, '').toLowerCase();
  const roots = [home, path.join(home, 'Documents'), process.env.OneDrive && path.join(process.env.OneDrive, 'Documents'),
    process.env.CLAUDE_PROJECT_DIR, input.project_dir].filter(Boolean).map(normalizePath);
  // find PATH ... -delete empties PATH the same way, unless a test picks only some files (-name '*.tmp').
  const findDelete = /(?:^|[;&|(\n])\s*find(?:\.exe)?\s+("[^"]*"|'[^']*'|\S+)([^;&|\n]*)\s-delete\b/gi;
  const picks = /\s-(?:i?name|i?path|i?wholename|i?regex|newer\w*|[acm]time|[acm]min|size|user|group|perm|empty|links|inum)\b/i;
  const finds = [...command.matchAll(findDelete)].filter(m => !picks.test(m[2])).map(m => words(m[1]));
  const lists = [...[...command.matchAll(remove)].map(m => words(m[1])), ...finds];
  for (const list of lists) {
    for (let arg of list) {
      arg = arg.replace(/^-(?:LiteralPath|Path):/i, '');
      if (/^-|^\/[sqfp]$/i.test(arg)) continue;
      if (arg === '*') arg = '.';
      arg = arg.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/]|$)/i, () => home)
        .replace(/^\/([a-z])\//i, '$1:/').replace(/[\\/]\*$/, '');
      if (!arg || /[*?]/.test(arg)) continue;
      const target = normalizePath(arg);
      if (roots.includes(target) || /^[a-z]:$/.test(target)) return true;
      if (!target.startsWith('\\\\') && require('fs').existsSync(path.join(target, '.git'))) return true;
    }
  }
  return false;
}
const fs = require('fs');
const localPath = require('path');

function guardPaths(input) {
  const reportedCwd = input.tool_input?.workdir || input.toolCall?.args?.Cwd || input.cwd;
  const rawCwd = reportedCwd || input.project_dir || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const path = /^[a-z]:[\\/]/i.test(rawCwd) ? localPath.win32 : localPath;
  const cwd = path.resolve(rawCwd);
  const resolve = value => {
    let expanded = value.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/]|$)/i, () => require('os').homedir())
      .replace(/^(?:\$env:(?:TEMP|TMP)|\$\{?(?:TEMP|TMP|TMPDIR)\}?|%(?:TEMP|TMP)%)(?=[\\/]|$)/i, () => require('os').tmpdir());
    if (!expanded || NULL_DEVICE.test(expanded) || /[*?]|^\$|^%|^\\\\|^\/\//.test(expanded) || /^\w+:\/\//.test(expanded)) return '';
    // Git Bash paths: /tmp is the user's temp folder, /e/x is E:\x.
    if (path === localPath.win32) expanded = expanded.replace(/^\/tmp(?=\/|$)/i, () => require('os').tmpdir()).replace(/^\/([a-z])(?=\/)/i, '$1:');
    return path.resolve(cwd, expanded);
  };
  const temps = [require('os').tmpdir(), process.env.TEMP, process.env.TMP].filter(Boolean).map(t => path.resolve(t));
  // Claude's own work folders (memory, scratchpad) live outside every project by design.
  const ownDirs = temps.map(t => path.join(t, 'claude'));
  const projects = path.join(require('os').homedir(), '.claude', 'projects');
  const ownFile = file => ownDirs.some(dir => pathInside(path, dir, file)) ||
    (pathInside(path, projects, file) && path.relative(projects, file).split(/[\\/]/)[1] === 'memory');
  let root = input.project_dir || process.env.CLAUDE_PROJECT_DIR;
  if (root && !path.isAbsolute(root)) root = '';
  if (!root && reportedCwd) {
    for (let folder = cwd; ; folder = path.dirname(folder)) {
      if (fs.existsSync(path.join(folder, '.git'))) { root = folder; break; }
      if (path.dirname(folder) === folder) break;
    }
  }
  return { path, resolve, root, temps, ownFile, ownWorktree: file => root && worktreeOf(path, root, file) };
}
// A write into a git worktree whose repo lives inside the project root is project work.
// Reads the worktree's .git file (no git spawn); the repo's worktrees/<name>/gitdir must point back to it.
function worktreeOf(path, root, file) {
  for (let folder = path.dirname(file); path.dirname(folder) !== folder; folder = path.dirname(folder)) {
    const dotGit = path.join(folder, '.git');
    const s = stat(dotGit);
    if (!s) continue;
    if (!s.isFile()) return false;
    try {
      const gitdir = path.resolve(folder, /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'))[1]);
      const back = path.resolve(gitdir, fs.readFileSync(path.join(gitdir, 'gitdir'), 'utf8').trim());
      if (back.toLowerCase() !== dotGit.toLowerCase()) return false;
      const commonFile = path.join(gitdir, 'commondir');
      const common = path.resolve(gitdir, fs.existsSync(commonFile) ? fs.readFileSync(commonFile, 'utf8').trim() : '../..');
      return pathInside(path, root, common);
    } catch { return false; }
  }
  return false;
}
// Output sent here is thrown away, not written to a file.
const NULL_DEVICE = /^(?:\/dev\/(?:null|stdout|stderr|tty)|nul:?|con:?)$/i;

const unquote = value => value?.replace(/["']/g, '');
const shellArgs = source => [...source.matchAll(/(?:[^ \t"']+|"[^"]*"|'[^']*')+/g)].map(match => unquote(match[0]));
const commands = (command, names) => {
  const invocation = new RegExp('^\\s*\\(?\\s*(' + names + ')(?:\\.exe)?\\s+([\\s\\S]+)$', 'i');
  return [...command.matchAll(/(?:[^;&|\r\n"']|"[^"]*"|'[^']*')+/g)]
    .map(segment => segment[0].match(invocation)).filter(Boolean);
};

function uploadDetails(command) {
  const transfers = [];
  for (const [, tool, body] of commands(command, 'curl|Invoke-WebRequest|Invoke-RestMethod|iwr|irm')) {
    const args = shellArgs(body);
    const files = [];
    const urls = [];
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (/^https?:\/\//i.test(arg)) urls.push(arg);
      if (/^-Uri:https?:\/\//i.test(arg)) urls.push(arg.slice(5));
      const option = /^curl$/i.test(tool)
        ? arg.match(/^(--upload-file|--form|--data(?:-ascii|-binary|-urlencode)?|--url)(?:=(.*))?$/i) || arg.match(/^(-T|-F|-d)(.*)$/)
        : arg.match(/^(-InFile)(?::(.*))?$/i);
      if (!option) continue;
      const flag = option[1].toLowerCase(), value = option[2] || args[++i] || '';
      if (flag === '--url') urls.push(value);
      else if (flag === '-t' || flag === '--upload-file' || flag === '-infile') {
        if (value && value !== '-' && value !== '.') files.push(value);
      } else {
        const file = (flag === '-f' || flag === '--form' ? value.match(/=(?:@|<)([^;]+)/) : value.match(/(?:^|=)@(.+)/))?.[1];
        if (file && file !== '-') files.push(file);
      }
    }
    if (files.length) {
      const hosts = urls.map(value => { try { return new URL(value).host; } catch { return ''; } }).filter(Boolean);
      transfers.push('Files: ' + files.join(', ') + '. Destination: ' + ([...new Set(hosts)].join(', ') || 'verify the URL in the command') + '.');
    }
  }
  return transfers.join(' ');
}

const stat = file => {
  try { return fs.statSync(file, { throwIfNoEntry: false }); } catch { return undefined; }
};

const listDir = dir => { try { return dir ? fs.readdirSync(dir, { withFileTypes: true }) : []; } catch { return []; } };

// One copy or move as { sources (may hold wildcards), dest, keeps (never replaces a file), recursive (a folder source
// merges into a same-named folder in dest), trees (folders whose subfolders all merge into dest) }. null: writes nothing.
function copyArgs(tool, body, paths) {
  if (/^(?:robocopy|xcopy)$/i.test(tool)) {
    const all = shellArgs(body), opts = [], values = [];
    // Git Bash needs //E for /E; robocopy /XF and /XD take a list of names.
    for (let i = 0, list = false; i < all.length; i++) {
      if (/^\/\/?-?[a-z]+(?::.*)?$/i.test(all[i])) { opts.push(all[i].replace(/^\/\//, '/').toUpperCase()); list = /^\/X[FD]$/.test(opts.at(-1)); }
      else if (!list) values.push(all[i]);
    }
    const has = (...names) => names.some(name => opts.some(opt => opt === name || opt.startsWith(name + ':')));
    if (has('/L')) return null; // list only
    const [src, dest, ...files] = values;
    if (!src) return null;
    const base = src.replace(/[\\/]+$/, '');
    if (/^robocopy$/i.test(tool)) {
      // Default robocopy replaces every changed file; only /XC /XN /XO together skip all existing ones.
      return { sources: (files.length ? files : ['*']).map(file => base + '/' + file), dest, recursive: false,
        keeps: has('/XC') && has('/XN') && has('/XO'), trees: has('/S', '/E', '/MIR') ? [base] : [],
        purges: has('/MIR', '/PURGE') };
    }
    // xcopy copies a folder's contents. Without /Y it prompts, but COPYCMD=/Y or piped input still overwrites: count it.
    const folder = stat(paths.resolve(src))?.isDirectory();
    return { sources: [folder ? base + '/*' : src], dest: dest || '.', recursive: false, keeps: false,
      trees: has('/S', '/E') ? [folder ? base : paths.path.dirname(src)] : [] };
  }
  if (/^(?:Copy-Item|Move-Item)$/i.test(tool)) {
    const all = [...body.matchAll(/(?:[^ \t,"']+|"[^"]*"|'[^']*')+(?:[ \t]*,[ \t]*(?:[^ \t,"']+|"[^"]*"|'[^']*')+)*/g)]
      .map(match => match[0]);
    const used = new Set();
    const named = re => {
      const i = all.findIndex(arg => re.test(arg));
      if (i < 0) return undefined;
      const value = all[i].split(/:(.*)/s)[1];
      used.add(i).add(value === undefined ? i + 1 : i);
      return value ?? all[i + 1];
    };
    const path = named(/^-(?:Path|LiteralPath)(?::|$)/i), dest = named(/^-Destination(?::|$)/i);
    const positional = all.filter((arg, i) => !used.has(i) && !arg.startsWith('-'));
    const switchOn = name => all.some(arg => new RegExp(`^-${name}(?::\\$true)?$`, 'i').test(arg));
    const sources = (path ?? positional.shift() ?? '').match(/(?:[^,"']|"[^"]*"|'[^']*')+/g) || [];
    return { sources: sources.map(value => unquote(value.trim())).filter(Boolean), dest: unquote(dest ?? positional.shift()),
      // Move-Item fails on an existing file unless -Force.
      keeps: /^Move-Item$/i.test(tool) && !switchOn('Force'), recursive: /^Copy-Item$/i.test(tool) && switchOn('Recurse'), trees: [] };
  }
  const all = shellArgs(body), sources = [], flags = [];
  let dest;
  for (let i = 0; i < all.length; i++) {
    const arg = all[i];
    const target = /^(?:cp|mv)$/i.test(tool) && (arg.match(/^--target-directory(?:=(.*))?$/) || arg.match(/^-([a-zA-Z]*?)t(.*)$/));
    if (target) {
      if (target.length > 2) flags.push(...target[1]); // -rt dir: the flags before t still count
      dest = target.at(-1) || all[++i];
    }
    else if (arg === '--no-clobber' || /^--update=none(?:-fail)?$/.test(arg)) flags.push('n');
    else if (arg === '--interactive') flags.push('i');
    else if (arg === '--force') flags.push('f');
    else if (arg === '--recursive' || arg === '--archive') flags.push('r');
    else if (/^-[a-zA-Z]/.test(arg)) flags.push(...arg.slice(1));
    else if (!arg.startsWith('-')) sources.push(arg);
  }
  // cp -n/-i never replace (no prompt answer = no); for mv the last of -i, -n, -f wins.
  const last = flags.filter(flag => 'inf'.includes(flag)).pop();
  const keeps = /^cp$/i.test(tool) ? flags.some(flag => flag === 'i' || flag === 'n') : /^mv$/i.test(tool) && (last === 'i' || last === 'n');
  return { sources, dest: dest ?? sources.pop(), keeps, recursive: /^cp$/i.test(tool) && flags.some(flag => 'rRa'.includes(flag)), trees: [] };
}

function robocopyPurgeTarget(command, paths) {
  for (const [, tool, body] of commands(command, 'robocopy')) {
    const copy = copyArgs(tool, body, paths);
    if (!copy?.purges || !copy.dest) continue;
    const target = paths.resolve(copy.dest);
    if (!target) return copy.dest;
    try {
      const dir = fs.opendirSync(target);
      try { if (dir.readSync()) return target; } finally { dir.closeSync(); }
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return target;
    }
  }
}

// Files a copy or move writes; those that replace an existing file's content also go into `replaced`,
// existing folders it copies into (and so may overwrite files inside) into `merged`. Folders are not walked: too slow for a hook.
function copyWrites(command, paths, sameFile, replaced, merged) {
  const destinations = [];
  for (const [, tool, body] of commands(command, 'cp|Copy-Item|copy|mv|Move-Item|robocopy|xcopy')) {
    const copy = copyArgs(tool, body, paths);
    if (!copy?.dest || !copy.sources.length) continue;
    const { sources, keeps, recursive } = copy;
    const add = file => { destinations.push(file); if (!keeps && replaced) replaced.add(file); };
    const merge = folder => { if (!keeps && merged && stat(folder)?.isDirectory()) merged.add(folder); };
    const dest = paths.resolve(copy.dest);
    if (!dest) continue;
    add(dest);
    if (!stat(dest)?.isDirectory()) {
      if (sources.length === 1 && sameFile && isSameFile(paths, paths.resolve(sources[0]), dest)) sameFile.add(dest);
      continue;
    }
    for (const value of sources) {
      if (!/[*?]/.test(value)) {
        const source = paths.resolve(value);
        if (source) {
          const file = paths.path.join(dest, paths.path.basename(source));
          add(file);
          if (recursive && stat(source)?.isDirectory()) merge(file);
          if (sameFile && isSameFile(paths, source, file)) sameFile.add(file);
        }
        continue;
      }
      const parent = paths.resolve(paths.path.dirname(value));
      const pattern = paths.path.basename(value);
      if (!parent || !stat(parent)?.isDirectory()) continue;
      const matcher = new RegExp('^' + pattern.split(/([*?])/).map(part => part === '*' ? '.*' : part === '?' ? '.' :
        part.replace(/[\\^$+.()|[\]{}]/g, '\\$&')).join('') + '$', 'i');
      for (const entry of listDir(parent)) {
        if (!matcher.test(entry.name)) continue;
        if (entry.isFile()) add(paths.path.join(dest, entry.name));
        else if (recursive && entry.isDirectory()) merge(paths.path.join(dest, entry.name));
      }
    }
    for (const tree of copy.trees) {
      for (const entry of listDir(paths.resolve(tree))) if (entry.isDirectory()) merge(paths.path.join(dest, entry.name));
    }
  }
  return destinations;
}

function shellWrites(command) {
  const writes = [];
  for (const [, tool, body] of commands(command, 'Set-Content|Add-Content|Out-File|New-Item|Move-Item|mv|move|tee')) {
    if (/^Move-Item$/i.test(tool)) {
      const { sources, dest } = copyArgs(tool, body);
      writes.push(...sources, dest);
      continue;
    }
    const args = shellArgs(body);
    const named = args.findIndex(arg => /^-(?:Path|LiteralPath|FilePath)(?::|$)/i.test(arg));
    const source = named >= 0 ? args[named].split(/:(.*)/s)[1] || args[named + 1] : args.find(arg => !arg.startsWith('-'));
    writes.push(source);
    if (/^(?:mv|move)$/i.test(tool)) {
      const dest = args.findIndex(arg => /^-Destination(?::|$)/i.test(arg));
      if (dest >= 0) writes.push(args[dest].split(/:(.*)/s)[1] || args[dest + 1]);
      else if (args.length >= 2) writes.push(args[args.length - 1]);
    }
  }
  for (const match of stripQuoted(command).matchAll(REDIRECT_TARGET)) writes.push(match[1] ?? match[2] ?? match[3]);
  return writes.filter(Boolean);
}

const DATA_OUTPUT = /\.(?:csv|tsv|parquet)$/i;
const OFFICE_OUTPUT = /\.(?:xlsx?|xlsm|docx?|pdf)$/i;

function isSameFile(paths, source, destination) {
  if (!source || !destination) return false;
  if (paths.path.relative(source, destination) === '') return true;
  try { return paths.path.relative(fs.realpathSync(source), fs.realpathSync(destination)) === ''; }
  catch { return false; }
}

function fileArgument(args, options) {
  const index = args.findIndex(arg => options.test(arg));
  return index >= 0 ? args[index].match(/[:=](.+)$/)?.[1] || args[index + 1] : undefined;
}

function outputFiles(command, paths, sameFile) {
  const result = [];
  function record(file, inputs = []) {
    const dest = file && paths.resolve(file);
    if (!dest) return;
    result.push(dest);
    if (inputs.some(input => isSameFile(paths, paths.resolve(input), dest))) sameFile.add(dest);
  }
  for (const [, tool, body] of commands(command, 'Export-Csv|Export-Excel|pandoc')) {
    const args = shellArgs(body);
    if (args.some(arg => /^-(?:Append|NoClobber)(?::\$?true)?$/i.test(arg))) continue;
    const index = args.findIndex(arg => /^(?:-LiteralPath|-Path|-o|--output)(?::|=|$)/i.test(arg));
    if (index >= 0) {
      const attached = args[index].match(/[:=](.+)$/)?.[1];
      const inputs = /^pandoc$/i.test(tool) ? args.slice(0, index).filter(arg => !arg.startsWith('-')) : [];
      record(attached || args[index + 1], inputs);
    } else if (!/^pandoc$/i.test(tool) && args[0] && !args[0].startsWith('-')) record(args[0]);
  }
  for (const [pipeline] of command.matchAll(/(?:[^;&\r\n"']|"[^"]*"|'[^']*')+/g)) {
    const stages = commands(pipeline, 'Import-Csv|Export-Csv');
    if (stages.length !== 2 || !/^Import-Csv$/i.test(stages[0][1]) || !/^Export-Csv$/i.test(stages[1][1])) continue;
    const incoming = shellArgs(stages[0][2]), outgoing = shellArgs(stages[1][2]);
    if (outgoing.some(arg => /^-(?:Append|NoClobber)(?::\$?true)?$/i.test(arg))) continue;
    const options = /^-(?:LiteralPath|Path)(?::|$)/i;
    const source = fileArgument(incoming, options) || incoming[0];
    record(fileArgument(outgoing, options) || outgoing[0], source ? [source] : []);
  }
  // Literal output paths only. Shell hooks cannot observe paths computed inside a script.
  for (const [, , body] of commands(command, 'python|python3|py')) {
    if (!/(?:^|\s)-c\s/.test(body)) continue;
    const inputs = [...body.matchAll(/\b(?:read_csv|read_table|read_parquet|read_excel|load_workbook|Document)\(\s*r?(["'])([^"'\r\n]+)\1/g)].map(match => match[2]);
    for (const [, , file, options] of body.matchAll(/\.(?:to_csv|to_parquet|to_excel|to_pdf|save)\(\s*(?:path_or_buf\s*=\s*)?r?(["'])([^"'\r\n]+)\1([^)]*)/g)) {
      if (!/\bmode\s*=\s*(['"])[ax]\1/.test(options)) record(file, inputs);
    }
  }
  for (const [, , body] of commands(command, 'duckdb')) {
    if (!/(?:^|\s)-c\s/.test(body)) continue;
    for (const [, query, file] of body.matchAll(/\bCOPY\s+(\([^;]+\)|[\w.]+)\s+TO\s+'([^']+)'/gi)) {
      const inputs = [...query.matchAll(/(?:\bFROM\s+|\bread_(?:csv(?:_auto)?|parquet)\(\s*)'([^']+)'/gi)].map(match => match[1]);
      record(file, inputs);
    }
  }
  return result;
}

function pathInside(path, base, file) {
  const relative = path.relative(base, file);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

function unitySceneChange(input, host) {
  const tool = host === 'agy' ? input.toolCall?.name : input.tool_name;
  if (!/^mcp__unityMCP__manage_scene$/i.test(tool || '')) return '';
  const args = (host === 'agy' ? input.toolCall?.args : input.tool_input) || {};
  const action = String(args.action || '').toLowerCase();
  const enabled = value => value === true || value === 'true';
  if (action === 'load' && enabled(args.additive)) return '';
  if (action === 'validate' && !enabled(args.auto_repair)) return '';
  if (!['load', 'close_scene', 'save', 'set_active_scene', 'move_to_scene', 'validate'].includes(action)) return '';
  return action + ' / ' + (args.scene_path || args.path || args.scene_name || args.name || 'verify the active scene');
}

// Rules that stay off unless harness-local.json lists them under "on" (mostly false alarms in normal work).
// guard-settings.ps1 keeps the same list; tests/guard-settings.test.ps1 checks they match.
const DEFAULT_OFF = ['outside-project-write'];
const ruleOn = (rule, opts) => (DEFAULT_OFF.includes(rule) ? (opts.on || []).includes(rule) : !(opts.off || []).includes(rule));

function decide(input, host = 'claude', opts = {}) {
  const n = normalize(input, host);
  // only Claude has a working "ask" prompt; elsewhere the user runs it themselves
  const prompt = host === 'claude' && !opts.strict && !NO_PROMPT_MODES.has(input.permission_mode);
  const ask = prompt ? 'ask' : 'deny';
  const self = prompt ? '' : ' No approval prompt is available here: if the user wants it, they run it themselves.';
  // harness-local.json (the user's own file): rules turned off (or on, for DEFAULT_OFF), and commands or paths always allowed.
  const on = (rule) => ruleOn(rule, opts);
  const targets = [n.allowCmd, ...(n.writePaths || []), ...(n.readPaths || [])].filter(Boolean);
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
  if (on('unity-scene-change') && blockOn(opts, 'unity')) {
    const change = unitySceneChange(input, host);
    if (change) return [ask, maskSecrets(`Harness: confirm the target scene and scope. ${change}.${self}`), 'unity-scene-change'];
  }
  if (on('root-delete') && n.cmd && scan(n.cmd, c => deletesRoot(c, input), dropProseKeepPaths))
    return [ask, `Harness: deleting a protected folder or all its contents requires approval for this specific deletion.${self}`, 'root-delete'];
  if (on('root-delete') && n.cmd && /\brobocopy\b/i.test(n.cmd)) {
    const paths = guardPaths(input);
    let target;
    scan(n.cmd, command => (target = robocopyPurgeTarget(command, paths)), c => c);
    if (target) return [ask, maskSecrets(`Harness: robocopy can delete files and directories that only exist at the destination. Confirm target: ${target}.${self}`), 'root-delete'];
  }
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
  if (on('external-upload') && n.cmd) {
    let details;
    scan(n.cmd, c => (details = uploadDetails(c)), c => c);
    if (details) return [ask, maskSecrets(`Harness: confirm this file upload. ${details}${self}`), 'external-upload'];
  }
  const protectData = on('data-overwrite') && blockOn(opts, 'data');
  const protectOffice = on('office-overwrite') && blockOn(opts, 'office');
  if ((n.cmd || n.writePaths?.some(Boolean)) && (protectData || protectOffice || on('bulk-overwrite') || on('outside-project-write'))) {
    const paths = guardPaths(input);
    const structured = (n.writePaths || []).map(paths.resolve).filter(Boolean);
    const writes = new Set(structured);
    const output = new Set();
    const sameFile = new Set();
    const merged = new Set();
    const replacements = new Set(host === 'codex'
      ? patchPaths(input.tool_input || {}, PATCH_REPLACES).map(paths.resolve).filter(Boolean) : []);
    if (n.cmd) scan(n.cmd, command => {
      for (const file of shellWrites(command).map(paths.resolve).filter(Boolean)) writes.add(file);
      if (protectData || protectOffice) for (const file of outputFiles(command, paths, sameFile)) output.add(file);
      for (const file of copyWrites(command, paths, protectData || protectOffice ? sameFile : null, replacements, merged)) writes.add(file);
      if (host === 'codex') for (const file of patchPaths(command, PATCH_REPLACES).map(paths.resolve).filter(Boolean)) replacements.add(file);
      return false;
    }, c => c);
    const folders = (Array.isArray(opts.protectedFolders) ? opts.protectedFolders : [])
      .filter(folder => typeof folder === 'string' && paths.path.isAbsolute(folder)).map(paths.resolve).filter(Boolean);
    if (protectData || protectOffice) for (const file of new Set([...writes, ...output])) {
      const rule = protectData && DATA_OUTPUT.test(file) ? 'data-overwrite' : protectOffice && OFFICE_OUTPUT.test(file) ? 'office-overwrite' : '';
      const protectedFolder = folders.some(folder => pathInside(paths.path, folder, file));
      if (!rule || (!sameFile.has(file) && !protectedFolder) || !stat(file)?.isFile()) continue;
      return [ask, maskSecrets(`Harness: confirm overwriting an existing source file or write a separate result. Target: ${file}.${self}`), rule];
    }
    if (on('bulk-overwrite')) {
      const existing = [...replacements].filter(file => stat(file)?.isFile());
      if (existing.length >= 2) return [ask, maskSecrets(`Harness: confirm overwriting ${existing.length} existing files. Targets: ${existing.slice(0, 4).join(', ')}.${self}`), 'bulk-overwrite'];
      if (merged.size) return [ask, maskSecrets(`Harness: confirm copying into existing folders; files with the same names inside are overwritten. Targets: ${[...merged].slice(0, 4).join(', ')}.${self}`), 'bulk-overwrite'];
    }
    if (on('outside-project-write') && paths.root) {
      // A new file in the temp folder replaces nothing; an existing one there may be another tool's state.
      const outside = [...writes].find(file => !pathInside(paths.path, paths.root, file) && !paths.ownFile(file) && !paths.ownWorktree(file)
        && !(paths.temps.some(temp => pathInside(paths.path, temp, file)) && !stat(file)?.isFile()));
      if (outside) return [ask, maskSecrets(`Harness: confirm writing outside the project. Target: ${outside}.${self}`), 'outside-project-write'];
    }
  }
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
// Blocks in the summary window at which a rule gets the "turn it off" hint (also used by guard-settings.ps1).
const FREQUENT = 5;

if (require.main === module && process.argv.includes('--summary')) {
  // For sync-harness.ps1 (점검하기.bat). No log yet: print nothing.
  const fs = require('fs'), path = require('path');
  const files = ['guard-log.1.jsonl', 'guard-log.jsonl'].map((f) => path.join(__dirname, f)).filter((f) => fs.existsSync(f));
  let local = {};
  try { local = JSON.parse(fs.readFileSync(path.join(__dirname, 'harness-local.json'), 'utf8').replace(/^﻿/, '')); } catch { }
  if (files.length) console.log(summarize(files.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)), new Date(), 7,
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
    const d = input ? decide(input, host, { strict: fs.existsSync(here('harness-strict.json')), blocks, off, on, allow, protectedFolders }) : null;
    if (d) {
      try { appendLog(logEntry(input, host, d)); } catch (e) { process.stderr.write(`guard-hook: log failed: ${e.message}\n`); } // never let logging change the decision
    }
    if (d && host === 'agy') out = { decision: d[0], reason: d[1] };
    else if (d) out = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: d[0], permissionDecisionReason: d[1] } };
  } catch (e) {
    process.stderr.write(`guard-hook: ${e.message}\n`);
    // Only an error kind: messages can quote the hook input (file contents, secrets). --probe never decides, so its I/O errors are not guard failures.
    const kind = e instanceof SyntaxError ? 'invalid-hook-json' : String(e.name || 'Error');
    if (!process.argv.includes('--probe')) try { appendLog({ time: new Date().toISOString(), cli: host, tool: '', rule: GUARD_ERROR, decision: 'allow', target: kind }); } catch { }
  }
  process.stdout.write(JSON.stringify(out));
}

module.exports = { decide, logEntry, summarize, DEFAULT_OFF };
