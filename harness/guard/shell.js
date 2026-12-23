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
const quotedParts = (cmd) => [...cmd.matchAll(/(["'])((?:(?!\1)[\s\S])*)\1/g)].map((m) => m[2]);
// `|` or `;` inside quoted text ends no command: Write-Output 'a | Out-File b.ts' only prints. Quoted paths stay.
const blankQuotedOps = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m) => m.replace(/[|;&({]/g, ' '));
// bashOuter: a bash line that only calls powershell; bash itself runs its unquoted `>` (UTF-8), so only the quoted script counts.
const PS_WRITE = {
  test: (cmd, bashOuter = false) => PS_CMDLET.test(blankQuotedOps(cmd)) || (!bashOuter && PS_REDIRECT.test(stripQuoted(cmd)))
    // Nested PowerShell scripts can sit inside quotes, so also check quoted parts outside -File arguments.
    || (NESTED_PS.test(dropProse(cmd)) && quotedParts(maskPowerShellFileArgs(cmd)).some((q) => PS_CMDLET.test(q) || PS_REDIRECT.test(stripQuoted(q)))),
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
  // Discards uncommitted work. A clean path for restore/checkout is checked in checks.js (discardedChanges).
  [/\bgit\b[^|;&\n]*\bclean\b(?![^|;&\n]*\s(?:-[a-zA-Z]*n[a-zA-Z]*|--dry-run)(?:\s|$))[^|;&\n]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?:\s|$)/m, 'git clean -f (deletes untracked files)'],
  [/\bgit\b[^|;&\n]*\bstash\s+(?:drop|clear)\b/, 'git stash drop / clear'],
  [/\bgit\b[^|;&\n]*\bbranch\b[^|;&\n]*\s-[a-zA-Z]*D[a-zA-Z]*(?:\s|$)/m, 'git branch -D (deletes unmerged work)'],
  [/\bgit\b[^|;&\n]*\bbranch\b(?=[^|;&\n]*\s(?:-[a-zA-Z]*d[a-zA-Z]*|--delete)(?:\s|$))(?=[^|;&\n]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?:\s|$))/m, 'git branch -D (deletes unmerged work)'],
  [/\bgit\b[^|;&\n]*\b(?:checkout|switch)\b[^|;&\n]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force|--discard-changes)(?:\s|$)/m, 'git checkout/switch --force (discards local changes)'],
  [/\bgit\b[^|;&\n]*\bworktree\s+remove\b[^|;&\n]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?:\s|$)/m, 'git worktree remove --force'],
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
const dropProse = (cmd, keepSubstitutions = false) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m, quote) => {
  if (keepSubstitutions && quote === '"' && /\$\(|`/.test(m)) return m;
  return /\s/.test(m) ? '""' : m;
});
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
const QUOTED_WORD = String.raw`"[^"]*"|'[^']*'`;
const OPTION_VALUE = String.raw`(?:${QUOTED_WORD}|[^\s;&|"']+)`;
const ENV_OPTION = String.raw`(?:-i|--ignore-environment|--|(?:-u|-C|--unset|--chdir)\s+${OPTION_VALUE}|--(?:unset|chdir)=${OPTION_VALUE})`;
const XARGS_VALUE_OPTION = String.raw`(?:-[aEdILnPs]|--(?:arg-file|eof|delimiter|replace|max-lines|max-args|max-procs|max-chars))`;
// A value-taking option must consume its value. Overlapping branches backtrack on repeated options.
const XARGS_OPTION = String.raw`(?:${XARGS_VALUE_OPTION}(?:\s+|=)${OPTION_VALUE}|(?!(?:${XARGS_VALUE_OPTION}|--)(?=\s|=|$))-[-\w]+)`;
const TIMEOUT = String.raw`timeout(?:\.exe)?(?:\s+(?:--foreground|--preserve-status|-v|--verbose|(?:-k|-s|--kill-after|--signal)(?:\s+|=)${OPTION_VALUE}))*\s+\d+(?:\.\d+)?[smhd]?`;
const SHELL_PREFIX = String.raw`(?:\{|if|then|elif|else|while|until|do|!|exec|start|call|nohup(?:\.exe)?|${TIMEOUT}|sudo(?:\s+(?:-E|-n|-[ug]\s+${OPTION_VALUE}))*|time(?:\s+-p)?|command(?:\s+-p)?(?:\s+--)?|xargs(?:\.exe)?(?:\s+${XARGS_OPTION})*(?:\s+--)?|env(?:\s+${ENV_OPTION})*)`;
// Skip quoted arguments before looking for shells after a command boundary.
const SHELL_AT = new RegExp(String.raw`(?:^|[;&|(\n])\s*(?:${SHELL_PREFIX}\s+|[A-Za-z_]\w*=(?:${QUOTED_WORD}|[^\s;&|"']*)\s+)*(?:[^\s;&|"']*[\\/])?(bash|sh|zsh|powershell|pwsh|cmd|find)(?:\.exe)?(?=\s)((?:\\[ \t]*;|[<>]&[\d-]+|[^;&|\n"']|${QUOTED_WORD})*)|${QUOTED_WORD}`, 'gi');
// find accepts escaped or quoted semicolons and standalone plus signs as -exec terminators.
const FIND_END = String.raw`(?:\\[ \t]*;|\s+(?:";"|';'|\+|"\+"|'\+')(?=\s|$))`;
const FIND_EXEC = new RegExp(String.raw`${QUOTED_WORD}|(?:^|\s)-exec(?:dir)?\s+((?:(?!${FIND_END})(?:${QUOTED_WORD}|[^"']))*)`, 'gi');
const SHELL_REDIRECT = new RegExp(String.raw`(${QUOTED_WORD})|(?:(?<!\S)\d+)?(?:>>?|<)(?:&[\d-]+|\s*(?:${QUOTED_WORD}|[^\s;&|<>"']+))`, 'g');
// PowerShell options that take a value (-WorkingDirectory "C:/Program Files").
const PS_VALUE_OPT = /^-(ExecutionPolicy|ep|ex|WorkingDirectory|wd|WindowStyle|w|OutputFormat|of|o|InputFormat|if|in|Version|v|ConfigurationName|config|SettingsFile|PSConsoleFile|CustomPipeName)$/i;
const wordValue = ([raw, doubleQuoted, singleQuoted]) => doubleQuoted ?? singleQuoted ?? raw;
const isPowerShell = (shell) => shell === 'powershell' || shell === 'pwsh';
const PS_FILE = /^-f(i(le?)?)?$/i;
const PS_COMMAND = /^-c(o(m(m(a(n(d)?)?)?)?)?)?$/i;
const PS_COMMAND_WITH_ARGS = /^-(?:cwa|commandwithargs)$/i;
const powerShellEntry = (shell, tokens) => {
  for (let i = 0; i < tokens.length; i++) {
    const arg = wordValue(tokens[i]);
    if (PS_FILE.test(arg) || PS_COMMAND.test(arg) || (shell === 'pwsh' && PS_COMMAND_WITH_ARGS.test(arg))) return i;
    if (PS_VALUE_OPT.test(arg)) i++;
    else if (!arg.startsWith('-')) return i;
  }
  return -1;
};
// Quoted literal arguments after a -File path are data. Keep expandable arguments for the write check.
const maskPowerShellFileArgs = (cmd) => cmd.replace(SHELL_AT, (invocation, shell, args) => {
  if (!shell || !isPowerShell(shell.toLowerCase())) return invocation;
  const tokens = [...args.matchAll(WORD)];
  const entry = powerShellEntry(shell.toLowerCase(), tokens);
  const path = tokens[entry + 1];
  if (entry < 0 || !path || !PS_FILE.test(wordValue(tokens[entry]))) return invocation;
  const tail = invocation.length - args.length + path.index + path[0].length;
  return invocation.slice(0, tail) + invocation.slice(tail).replace(/"[^"]*"|'[^']*'/g, (arg) => (
    arg.startsWith('"') && /[$`\\]/.test(arg) ? arg : '""'
  ));
});
// cmd strips the first and last double quotes when the command starts with a quote and has multiple pairs.
const cmdScript = (args, first) => {
  if (!first) return null;
  const tail = args.slice(first.index).trimEnd();
  const lastQuote = tail.lastIndexOf('"');
  if (first[1] != null && lastQuote >= first[0].length) return tail.slice(1, lastQuote) + tail.slice(lastQuote + 1);
  return wordValue(first) + args.slice(first.index + first[0].length).trimEnd();
};
const scriptOf = (shell, commandArgs) => {
  const args = commandArgs.replace(SHELL_REDIRECT, (_, quoted) => quoted ?? ' ');
  const tokens = [...args.matchAll(WORD)];
  if (isPowerShell(shell)) {
    const entry = powerShellEntry(shell, tokens);
    if (entry < 0) return null;
    const arg = wordValue(tokens[entry]);
    if (shell === 'pwsh' && PS_COMMAND_WITH_ARGS.test(arg)) return tokens[entry + 1] ? wordValue(tokens[entry + 1]) : null;
    if (PS_COMMAND.test(arg)) return tokens.slice(entry + 1).map(wordValue).join(' ');
    if (PS_FILE.test(arg)) return null;
    // Windows PowerShell defaults to -Command. pwsh defaults to -File.
    return shell === 'powershell' ? tokens.slice(entry).map(wordValue).join(' ') : null;
  }
  for (let i = 0; i < tokens.length; i++) {
    const a = wordValue(tokens[i]);
    if (shell === 'cmd') {
      if (/^\/[ck]$/i.test(a)) return cmdScript(args, tokens[i + 1]);
      continue;
    }
    if (/^-[a-z]*c[a-z]*$/.test(a)) return tokens[i + 1] ? wordValue(tokens[i + 1]) : null;
    if (/^(?:[-+][oO]|--rcfile|--init-file)$/.test(a)) { i++; continue; }
    if (!/^[-+]/.test(a)) return null;
  }
  return null;
};
// eval / iex / a literal piped into a shell run code the guard can read only when it is a plain string.
// Splits a command into pipelines of stages of words: quotes removed, `q` = was quoted, `dyn` = has $var, $(..), backticks or <(..).
const pipelines = (cmd) => {
  const out = [];
  let stages = [[]], words = stages[0], w = null;
  const endWord = () => { if (w) { words.push(w); w = null; } };
  const endLine = () => { endWord(); if (stages.some((s) => s.length)) out.push(stages); stages = [words = []]; };
  const add = (v, dyn, raw = v) => { w = w || { v: '', raw: '', dyn: false, q: false }; w.v += v; w.raw += raw; w.dyn = w.dyn || dyn; };
  const quote = () => { w = w || { v: '', raw: '', dyn: false, q: false }; w.q = true; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i], next = cmd[i + 1];
    if (c === "'") {
      const e = cmd.indexOf("'", i + 1), end = e < 0 ? cmd.length : e;
      quote(); add(cmd.slice(i + 1, end), false, cmd.slice(i, end + 1)); i = end;
    } else if (c === '"') {
      quote(); let j = i + 1, v = '', dyn = false;
      for (; j < cmd.length && cmd[j] !== '"'; j++) {
        if (cmd[j] === '\\' && /["\\$`]/.test(cmd[j + 1] || '')) v += cmd[++j];
        else if (cmd[j] === '`' && cmd[j + 1] === '$') v += cmd[++j]; // PowerShell escape; in bash a `$x` substitution still ends in a dyn backtick
        else { dyn = dyn || cmd[j] === '$' || cmd[j] === '`'; v += cmd[j]; }
      }
      add(v, dyn, cmd.slice(i, j + 1)); i = j;
    } else if (c === '\\') { if (next != null && next !== '\n') add(next, false); i++; }
    else if (c === '$' || c === '`') add(c, true);
    else if (c === ' ' || c === '\t' || c === '\r') endWord();
    else if (c === '\n' || c === ';' || c === ')') endLine();
    else if (c === '&') { if (/[<>]/.test(cmd[i - 1] || '') || next === '>') add(c, false); else endLine(); }
    else if (c === '|') {
      if (next === '|') { endLine(); i++; } else { endWord(); stages.push(words = []); if (next === '&') i++; }
    } else if (c === '(') {
      if (w && /[$<>]$/.test(w.raw)) add(c, true);
      else { endWord(); if (words.length) words.push({ v: '(', raw: '(', dyn: false, q: false, paren: true }); }
    } else add(c, false);
  }
  endLine();
  return out;
};
const WRAP_SHELLS = new Set(['sh', 'bash', 'zsh', 'powershell', 'pwsh']);
const WRAP_HINT = /eval|iex|invoke-expression|sh\b|pwsh|powershell/i;
const WRAP_PREFIX = new Set(['sudo', 'exec', 'nohup', 'command', 'time', 'env', 'call', 'start']);
const WHOLE_SUBSTITUTION = /^["']?\s*(?:\$\{?\w+\}?|\$\(.*\)|`.*`)\s*["']?$/;
// Index of the command word: after VAR=x assignments and sudo-style prefixes.
const headOf = (words) => {
  let k = 0;
  while (k < words.length && !words[k].q && (/^[A-Za-z_]\w*=/.test(words[k].v) || WRAP_PREFIX.has(words[k].v.toLowerCase()))) k++;
  return k;
};
const baseName = (word) => word.v.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
// A fully literal string (null otherwise). A ( marker means iex(...): exactly one quoted string.
const literalOf = (args) => {
  const a = args.filter((x) => !x.paren);
  return !a.length || a.some((x) => x.dyn) || (a.length !== args.length && (a.length !== 1 || !a[0].q)) ? null : a.map((x) => x.v).join(' ');
};
// The literal text a stage prints (echo 'x', printf 'x', 'x'), or null.
const printed = (stage) => {
  if (stage.length === 1 && stage[0].q && !stage[0].dyn) return stage[0].v;
  const k = headOf(stage);
  if (!stage[k]) return null;
  const name = baseName(stage[k]);
  if (!['echo', 'printf', 'write-output'].includes(name)) return null;
  const args = stage.slice(k + 1);
  if (name === 'printf' && (args.length !== 1 || /[%\\]/.test(args[0].v))) return null;
  if (name !== 'printf') while (args[0] && !args[0].q && /^-[a-z]+$/i.test(args[0].v)) args.shift();
  return literalOf(args);
};
// shortcut: only eval/iex/pipe-into-shell forms are read; alias, functions, source of a written file and python exec stay unseen.
const wrapped = (cmd) => {
  const res = { scripts: [], opaque: false };
  if (!WRAP_HINT.test(cmd)) return res;
  cmd = dropHeredocs(cmd);
  const take = (lit) => (lit == null ? (res.opaque = true) : res.scripts.push(lit));
  for (const stages of pipelines(cmd)) stages.forEach((stage, i) => {
    const k = headOf(stage);
    if (!stage[k]) return;
    const name = baseName(stage[k]);
    let rest = stage.slice(k + 1);
    const piped = () => take(i > 0 ? printed(stages[i - 1]) : '');
    if (name === 'eval' || name === 'iex' || name === 'invoke-expression') {
      let s = 0;
      if (name !== 'eval') while (rest[s] && !rest[s].q && PS_COMMAND.test(rest[s].v)) s++;
      rest = rest.slice(s);
      if (rest.length) take(literalOf(rest)); else if (i > 0) piped();
    } else if (WRAP_SHELLS.has(name)) {
      const ps = isPowerShell(name), here = rest.findIndex((x) => !x.q && x.v === '<<<');
      // POSIX shells: options end at the script operand (bash x.sh -c y passes -c to x.sh); -O/+O/--rcfile take a value.
      let ci = -1, operand = false, stdin = false;
      if (ps) ci = rest.findIndex((x) => !x.q && PS_COMMAND.test(x.v));
      else for (let j = 0; j < rest.length && ci < 0 && !operand; j++) {
        const x = rest[j];
        if (!x.q && /^-[a-z]*c[a-z]*$/.test(x.v)) ci = j;
        else if (!x.q && x.v === '--') { operand = j + 1 < rest.length; break; }
        else if (!x.q && /^-[a-z]*s[a-z]*$/.test(x.v)) stdin = true;
        else if (!x.q && /^(?:[-+][oO]|--rcfile|--init-file)$/.test(x.v)) j++;
        else if (x.q || !/^(?:[-+]|\d*[<>])/.test(x.v)) operand = true;
      }
      if (here >= 0 && rest[here + 1]) take(literalOf([rest[here + 1]]));
      else if (rest.some((x) => /^[<>]\(/.test(x.raw))) res.opaque = true;
      else if (ci >= 0) { if (rest[ci + 1] && rest[ci + 1].dyn && WHOLE_SUBSTITUTION.test(rest[ci + 1].raw)) res.opaque = true; }
      else if (i > 0 && (ps ? rest.every((x) => x.v.startsWith('-')) : !operand || stdin)) piped();
    }
  });
  return res;
};
// True when the command runs code the guard cannot read: eval/iex of a non-literal, or a stream piped into a shell.
const hasOpaqueExec = (cmd) => wrapped(cmd).opaque;
const scriptParts = (cmd, depth) => [...wrapped(cmd).scripts, ...[...cmd.matchAll(SHELL_AT)].flatMap(([, shell, args]) => {
  if (!shell) return [];
  const name = shell.toLowerCase();
  if (name === 'find') return depth > 1 ? [...args.matchAll(FIND_EXEC)]
    .filter((m) => m[1]).flatMap((m) => scriptParts(m[1], depth - 1)) : [];
  const script = scriptOf(name, args);
  return script == null ? [] : [script];
})];
// Test the command without quoted prose, plus each script a nested shell runs.
const scan = (cmd, test, drop = dropProse) => test(drop(cmd)) || scanNested(cmd, test, 4);
// Shells nested deeper (bash -c 'sh -c "rm -rf ~"'): only their own scripts, a few levels at most.
const scanNested = (cmd, test, depth) => depth > 0 && scriptParts(cmd, depth).some((q) => {
  const script = inner(q);
  return test(script) || scanNested(script, test, depth - 1);
});
// For write checks: a quoted string with spaces that starts like a path ("C:/Users/John Doe/...", "~/...") is kept.
// shortcut: a quoted relative path with spaces ("My Project/Assets/A.unity") is still dropped as prose.
const PATHLIKE = /^["'](?:[A-Za-z]:[\\/]|[~$%]|\.{0,2}[\\/])/;
const dropProseKeepPaths = (cmd) => cmd.replace(/(["'])(?:(?!\1).)*\1/g, (m) => (/\s/.test(m) && !PATHLIKE.test(m) ? '""' : m));
// Shell words with quotes removed; a quoted word may contain spaces.
const WORD = /"([^"]*)"|'([^']*)'|\S+/g;
const words = (s) => [...s.matchAll(WORD)].map(wordValue);

// Shell commands that write, copy or move onto Unity files (reading them, e.g. cat/grep, stays allowed).
// [^;&|\n]: one command per line, so a `cat` on the next line is not an argument.
const WRITER = /(?:^|[\s;&|(])(?:cp|mv|copy|move|ren|rename|Copy-Item|Move-Item|Rename-Item|tee|Tee-Object|Set-Content|Add-Content|Out-File)(?:\.exe)?\s+([^;&|\n]*)/gi;
const REDIRECT_TARGET = />>?\s*(?:"([^"]+)"|'([^']+)'|([^\s'"|;&]+))/g;
const DELETER = /(?:^|[\s;&|(])(?:rm|rmdir|del|erase|Remove-Item|ri|Clear-Content|clc)(?:\.exe)?\s+([^;&|\n]*)/gi;

// Harness files: editing them can switch the guard or the rules off. Hook configs anywhere (a project's
// .claude/settings.json can set disableAllHooks); harness scripts and built rules only under a user home.
// CLAUDE.local.md (personal rules) and the repo's harness/ sources stay editable.
// shortcut: relative paths from the home folder (.claude/guard-hook.js) and writes by node/python are not seen; not a sandbox.
const HOOK_CONFIG = /(?:^|\/)\.claude\/settings(?:\.local)?\.json$|(?:^|\/)\.codex\/(?:hooks\.json|config\.toml)$|(?:^|\/)\.gemini\/(?:config\/hooks\.json|antigravity-cli\/settings\.json)$/i;
const HOME = String.raw`(?:^(?:~|\$\{?home\}?|\$\{?env:userprofile\}?|\$\{?userprofile\}?|%userprofile%)|\/users\/[^/]+)\/`;
const HOME_FILE = new RegExp(HOME + String.raw`(?:\.claude\/(?:guard(?:\/[^\/]*)?|guard-hook\.js|harness-reminder\.(?:js|md)|harness-(?:blocks|strict|local)\.json|claude(?:\.base)?\.md|(?:sync|update)-harness\.ps1|check-codex-hooks\.js)|\.codex\/agents\.md|\.gemini\/gemini\.md)$`, 'i');
// The whole folder (rm -rf ~/.claude, mv ~/.codex ...) or a hook folder.
const HOME_DIR = new RegExp(HOME + String.raw`(?:\.claude|\.codex|\.gemini|\.gemini\/config)\/?$`, 'i');
// Starting the app or guard switch needs the same approval as editing the protected settings.
// Only an invocation counts (start of a command, -File, &, cmd /c, start); reading or searching the file is fine.
const USER_SETTINGS_ENTRY = String.raw`(?:guard-settings\.ps1|안전장치-설정하기\.bat|harness-manager\.ps1|AI-CLI-Harness\.exe)`;
// A file method's ( (z.write('...exe') in python -c) is not a subshell. Only methods that never run their argument:
// os.system(, .Run(, .execSync( do, so any other glued ( still counts; so does a write to a process's stdin.
const RUNS_GUARD_SWITCH = new RegExp(String.raw`(?:^|[;&|]|(?<!(?<!stdin|StandardInput)\.(?:write|writestr|copyFileSync|copyfile|copy2?|move|rename))\(|-File\s+|&\s*|\/c\s+|\bstart\s+|\bStart-Process\s+(?:-FilePath\s+)?)\s*` +
  String.raw`(?:"[^"\r\n]*${USER_SETTINGS_ENTRY}"|'[^'\r\n]*${USER_SETTINGS_ENTRY}'|[^\s;&|"']*${USER_SETTINGS_ENTRY}(?=\s|[;&|)]|$))`, 'im');
const isHarnessFile = (p) => {
  const n = String(p).replace(/['"]/g, '').replace(/\\/g, '/');
  return HOOK_CONFIG.test(n) || HOME_FILE.test(n) || HOME_DIR.test(n);
};
// PowerShell started from another shell (Bash -> powershell -Command ...) gets the PowerShell write rules too.
// Only a real invocation counts: powershell/pwsh followed by an option, not the word in some text.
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
// Commands that run inside another one: $(...), <(...), >(...), (...) and `...` (not in PowerShell, where ` escapes),
// also inside double quotes or an assignment (x=$(curl ...)). Single quotes keep them as text. Nested ones too.
const substitutions = (cmd, backticks, depth = 4) => {
  const out = [];
  let q = '';
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (q === "'") { if (ch === "'") q = ''; continue; }
    // Escapes: \ in bash, ` in PowerShell ("`$(x)" prints the text).
    if (ch === (backticks ? '\\' : '`')) { i++; continue; }
    if (ch === "'" && !q) { q = ch; continue; }
    if (ch === '"') { q = q ? '' : ch; continue; }
    let end = -1;
    const prev = cmd[i - 1] || '';
    const open = ch === '(' && ((prev === '$' && cmd[i - 2] !== (backticks ? '\\' : '`')) || (!q && /^$|[\s;&|=(<>]/.test(prev)));
    if (open) {
      for (let k = i + 1, d = 1, iq = ''; k < cmd.length; k++) {
        const c = cmd[k];
        if (iq) { if (c === iq) iq = ''; } else if (c === '"' || c === "'") iq = c; else if (c === '(') d++; else if (c === ')' && --d === 0) { end = k; break; }
      }
    } else if (ch === '`' && backticks) end = cmd.indexOf('`', i + 1);
    if (end < 0) continue;
    const body = cmd.slice(i + 1, end);
    out.push(body, ...(depth > 1 ? substitutions(body, backticks, depth - 1) : []));
    i = end;
  }
  return out;
};
// The command, then each substitution as a command of its own, so every check sees what really runs.
const clean = (cmd, backticks = true) => {
  const text = allowText(cmd);
  return [text, ...substitutions(text, backticks)].map(normalizeCmd).join(' ; ');
};
// A script inside a nested shell's quotes gets the same treatment.
// Its quoted -m/--message value is message text, as at the top level (where quoted prose is dropped).
const MESSAGE_VALUE = /((?:^|\s)(?:-[a-zA-Z]*m|--message)(?:\s+|=))(["'])(?:(?!\2)[\s\S])*\2/g;
// A value with $( or ` runs a command, so it stays.
const inner = (q) => {
  const text = dropComments(q).replace(MESSAGE_VALUE, (m, pre) => (/[$`]/.test(m.slice(pre.length)) ? m : `${pre}""`));
  return [text, ...substitutions(text, true)].map(normalizeCmd).join(' ; ');
};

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
    const cmd = clean(ti.command, !(tool === 'PowerShell' || host === 'codex'));
    const psHost = tool === 'PowerShell' || host === 'codex';
    // An escaped `\>` reaches powershell as its own redirect, so such a line is checked whole.
    return { ps: psHost || NESTED_PS.test(dropProse(cmd)), bashOuter: !psHost && !/\\>/.test(cmd), cmd, allowCmd: allowText(ti.command), writePaths };
  }
  if (['Edit', 'Write', 'MultiEdit'].includes(tool)) writePaths.push(String(ti.file_path || ''));
  if (tool === 'NotebookEdit') writePaths.push(String(ti.notebook_path || ''));
  if (tool === 'Read') return { writePaths, readPaths: [String(ti.file_path || '')] };
  if (tool === 'Grep') return { writePaths, readPaths: [String(ti.path || '')] };
  return { writePaths };
}

module.exports = { hasOpaqueExec, UNITY_EXT, stripQuoted, quotedParts, dropProse, words, WRITER, REDIRECT_TARGET, DELETER, HOME, PS_WRITE, SED_INPLACE, GIT_RISKY, patchPaths, PATCH_REPLACES, isSecret, glueQuoted, readsSecret, scan, dropProseKeepPaths, RUNS_GUARD_SWITCH, isHarnessFile, normalize };
