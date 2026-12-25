const { UNITY_EXT, stripQuoted, quotedParts, dropProse, words, WRITER, REDIRECT_TARGET, DELETER, HOME, isSecret } = require('./shell');
const { execFileSync } = require('child_process');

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
// A copy into a temp, _ai/_claude or backup folder outside Assets is a snapshot, not a hand edit of the project.
// A relative path counts from the hook's cwd; a command that cd's into Assets gets no exemption.
const SCRATCH = /(^|[\\/])(_ai|_claude|te?mp|backups?)[\\/]|^["']?(\$\{?(TMP|TEMP)\b|\$env:(TEMP|TMP)\b|%TEMP%)/i;
const IN_ASSETS = /(^|[\\/])Assets([\\/]|$)/i;
const unityTarget = (p, cwd = '') => UNITY_EXT.test(p)
  && !(SCRATCH.test(p) && !IN_ASSETS.test(p) && !(!/^(["']?[\\/$%~]|[a-z]:)/i.test(p) && IN_ASSETS.test(cwd)));
const writesUnity = (c, cwd = '') => writeTargets(c).some((p) => unityTarget(p, /\bcd\b[^;&|]*Assets/i.test(c) ? 'Assets' : cwd));


// office block: Office/HWP/PDF files are binary (zip or OLE); a text edit tool writing one always corrupts it.
const OFFICE_BINARY = /\.(xlsx|xlsm|xls|docx|doc|pptx|ppt|hwp|hwpx|pdf)$/i;
// web block: commands that wipe a database or schema (Replit 2025: an agent ran these on a live DB).
const DB_RESET = /\b(?:prisma(?:\.exe)?\s+(?:migrate\s+reset|db\s+push\b[^|;&\n]*--(?:force-reset|accept-data-loss))|supabase(?:\.exe)?\s+db\s+reset|drizzle-kit(?:\.exe)?\s+push\b[^|;&\n]*--force|(?:manage\.py|django-admin(?:\.exe)?)\s+(?:flush|reset_db)|(?:rails|rake)(?:\.exe)?\s+db:(?:drop|reset)|alembic(?:\.exe)?\s+downgrade\s+base|dropdb(?:\.exe)?)\b(?![^|;&\n]*\s--dry-run(?=[\s"']|$))/i;
const SQL_WIPE = /\b(?:DROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE\s+TABLE)\b/i;
// SQL is passed quoted (psql -c "DROP TABLE x"), so quoted parts are checked when a database client runs;
// `grep "DROP TABLE" migrations/` has no client, so it stays a search.
const DB_CLIENT = /(?:^|[\s;&|(])(?:psql|mysql|mariadb|sqlite3|sqlcmd|mongosh|duckdb|clickhouse-client)(?:\.exe)?\b/i;
// Only SQL in the same pipeline as the client (psql -c "...", echo "..." | psql), not in a later echo or commit message.
const pipelines = (c) => {
  const qs = [];
  const t = c.replace(/(["'])(?:(?!\1)[\s\S])*\1/g, (m) => `\0${qs.push(m) - 1}\0`);
  // A newline right after | continues the pipeline.
  return t.split(/&&|\|\||;|(?<!\|\s*)\n/).map((p) => p.replace(/\0(\d+)\0/g, (m, i) => qs[i]));
};
const dbWipe = (c) => DB_RESET.test(dropProse(c)) || SQL_WIPE.test(dropProse(c))
  || pipelines(c).some((p) => DB_CLIENT.test(dropProse(p)) && quotedParts(p).some((q) => SQL_WIPE.test(q)));
// web block: production deploys and package publishing are outward and hard to undo. A --dry-run is fine.
const DEPLOY = /\b(?:vercel\b[^|;&\n]*\s--prod\b|netlify(?:\.exe)?\s+deploy\b[^|;&\n]*\s--prod\b|wrangler(?:\.exe)?\s+(?:deploy|publish)\b|fly(?:ctl)?(?:\.exe)?\s+deploy\b|firebase(?:\.exe)?\s+deploy\b|(?:npm|pnpm|yarn)(?:\.exe)?\s+publish\b|terraform(?:\.exe)?\s+(?:apply|destroy)\b|(?:cdk|serverless|sls)(?:\.exe)?\s+deploy\b)(?![^|;&\n]*\s--dry-run(?=[\s"']|$))/i;
// A printer's arguments (`echo vercel --prod`) are not run: drop them, but only for a printer in command position
// (`find -name echo -exec vercel --prod` still runs it). `$(`, backticks and `(` end them: `echo $(npm publish)` runs it.
const PRINTED = /(^|[;&|\r\n({])([ \t]*(?:(?:then|do|else)[ \t]+)?)(?:echo|printf|Write-Output|Write-Host)(?:\.exe)?[ \t][^|;&\r\n$`(]*/gi;
const deploys = (c) => DEPLOY.test(c.replace(PRINTED, '$1$2'));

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
  // `((curl ...))` and `LC_ALL=C (curl ...)` still run curl.
  const invocation = new RegExp('^[\\s(]*(?:[A-Za-z_]\\w*=(?:\'[^\']*\'|"[^"]*"|\\S*)\\s+[\\s(]*)*(' + names + ')(?:\\.exe)?\\s+([\\s\\S]+)$', 'i');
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

// Export-Excel accepts -NoClobber but ignores it and still writes.
const keepsFile = (tool, args) => args.some(arg => (/^Export-Excel$/i.test(tool) ? /^-Append(?::\$?true)?$/i : /^-(?:Append|NoClobber)(?::\$?true)?$/i).test(arg));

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
    if (keepsFile(tool, args)) continue;
    const index = args.findIndex(arg => /^(?:-LiteralPath|-Path|-o|--output)(?::|=|$)/i.test(arg));
    if (index >= 0) {
      const attached = args[index].match(/[:=](.+)$/)?.[1];
      const inputs = /^pandoc$/i.test(tool) ? args.slice(0, index).filter(arg => !arg.startsWith('-')) : [];
      record(attached || args[index + 1], inputs);
    } else if (!/^pandoc$/i.test(tool) && args[0] && !args[0].startsWith('-')) record(args[0]);
  }
  for (const [pipeline] of command.matchAll(/(?:[^;&\r\n"']|"[^"]*"|'[^']*')+/g)) {
    const stages = commands(pipeline, 'Import-Csv|Export-Csv|Import-Excel|Export-Excel');
    if (stages.length !== 2 || !/^Import-(?:Csv|Excel)$/i.test(stages[0][1]) || !/^Export-(?:Csv|Excel)$/i.test(stages[1][1])) continue;
    const incoming = shellArgs(stages[0][2]), outgoing = shellArgs(stages[1][2]);
    if (keepsFile(stages[1][1], outgoing)) continue;
    const options = /^-(?:LiteralPath|Path)(?::|$)/i;
    const source = fileArgument(incoming, /^-(?:LiteralPath|Path|FullName)(?::|$)/i) || incoming[0];
    // -Path/-FullName take an array (a.xlsx, b.xlsx), and a quoted path may hold a comma: compare whole and split tokens.
    const sources = [source, ...incoming.filter(arg => !arg.startsWith('-'))].filter(Boolean);
    record(fileArgument(outgoing, options) || outgoing[0], sources.flatMap(arg => [arg, ...arg.split(',')]).filter(Boolean));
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
  const args = (host === 'agy' ? input.toolCall?.args : input.tool_input) || {};
  // agy names MCP tools mcp_<server>_<tool>.
  if (!/^mcp__?unityMCP__?manage_scene$/i.test(tool || '')) return '';
  const action = String(args.action || '').toLowerCase();
  const enabled = value => value === true || value === 'true';
  if (action === 'load' && enabled(args.additive)) return '';
  if (action === 'validate' && !enabled(args.auto_repair)) return '';
  // save and set_active_scene pass (user decision 2026-12-23): no wrong-scene save seen; Codex and auto mode cannot answer an ask.
  if (!['load', 'close_scene', 'move_to_scene', 'validate'].includes(action)) return '';
  return action + ' / ' + (args.scene_path || args.path || args.scene_name || args.name || 'verify the active scene');
}

// High-confidence secret patterns for staged git diffs. Never include raw matched values in messages.
const COMMIT_SECRET_PATTERNS = [
  ['private-key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
  ['openai-key', /\bsk-(?!ant-)(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/],
  ['anthropic-key', /\bsk-ant-[A-Za-z0-9_-]{16,}\b/],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ['gitlab-token', /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ['slack-token', /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/],
  ['aws-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['url-credentials', /[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`]+:[^\s/@"'`]{4,}@/i],
];

function hasGitRepo(dir) {
  if (!dir || !stat(dir)?.isDirectory()) return false;
  const path = /^[a-z]:[\\/]/i.test(dir) ? localPath.win32 : localPath;
  for (let folder = path.resolve(dir); ; folder = path.dirname(folder)) {
    const dotGit = path.join(folder, '.git');
    const s = stat(dotGit);
    if (s?.isFile()) return true;
    if (s?.isDirectory() && stat(path.join(dotGit, 'HEAD'))?.isFile()) return true;
    if (path.dirname(folder) === folder) return false;
  }
}

function expandGitPath(value, baseDir, paths) {
  let expanded = value.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/]|$)/i, () => require('os').homedir())
    .replace(/^(?:\$env:(?:TEMP|TMP)|\$\{?(?:TEMP|TMP|TMPDIR)\}?|%(?:TEMP|TMP)%)(?=[\\/]|$)/i, () => require('os').tmpdir());
  if (paths.path === localPath.win32) {
    expanded = expanded.replace(/^\/tmp(?=\/|$)/i, () => require('os').tmpdir()).replace(/^\/([a-z])(?=\/)/i, '$1:');
  }
  return paths.path.resolve(baseDir, expanded);
}

// Each git call in a command with the repository it runs in (cd/Set-Location/pushd and -C followed);
// args[i] is the subcommand.
function gitCalls(command, paths) {
  const calls = [];
  const globalTakesArg = new Set(['-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']);
  let currentDir = paths.resolve('.');
  for (const [, tool, body] of commands(command, 'cd|Set-Location|sl|pushd|git')) {
    const args = shellArgs(body);
    if (!/^git$/i.test(tool)) {
      let dirArg = '';
      let cdAfterDash = false;
      for (let k = 0; k < args.length; k++) {
        const a = args[k];
        if (cdAfterDash) { dirArg = a; break; }
        if (a === '--') { cdAfterDash = true; continue; }
        const attached = a.match(/^-(?:Path|LiteralPath):(.+)$/i);
        if (attached) { dirArg = attached[1]; break; }
        if (/^(?:-(?:Path|LiteralPath|P|L)|\/d)$/i.test(a)) continue;
        if (a === '-' || a.startsWith('-')) continue;
        dirArg = a;
        break;
      }
      if (dirArg) currentDir = expandGitPath(dirArg, currentDir, paths);
      continue;
    }
    let repoDir = currentDir;
    let i = 0;
    while (i < args.length && args[i].startsWith('-')) {
      const arg = args[i];
      if (arg === '-C') {
        const next = args[++i];
        if (next) repoDir = expandGitPath(next, repoDir, paths);
      } else if (arg.startsWith('-C') && arg.length > 2) {
        repoDir = expandGitPath(arg.slice(2), repoDir, paths);
      } else if (globalTakesArg.has(arg)) {
        i++;
      }
      i++;
    }
    calls.push({ dir: repoDir, args, i });
  }
  return calls;
}

// `git restore` / `git checkout -- <path>` overwrite local edits only when the path has some; a clean path is a no-op.
function discardedChanges(command, paths) {
  for (const { dir, args, i } of gitCalls(command, paths)) {
    const sub = args[i];
    const rest = args.slice(i + 1);
    let specs = null;
    if (sub === 'restore') {
      const staged = rest.some(a => a === '--staged' || /^-[a-zA-Z]*S/.test(a));
      const worktree = rest.some(a => a === '--worktree' || /^-[a-zA-Z]*W/.test(a));
      if (staged && !worktree) continue;
      specs = [];
      for (let j = 0; j < rest.length; j++) {
        const a = rest[j];
        if (a === '--') { specs.push(...rest.slice(j + 1)); break; }
        if (a === '-s' || a === '--source') { j++; continue; }
        if (!a.startsWith('-')) specs.push(a);
      }
    } else if (sub === 'checkout') {
      const dash = rest.indexOf('--');
      if (dash >= 0) specs = rest.slice(dash + 1);
      else {
        // Without `--`, git reads `<ref> <path>...`, or a lone arg as a path when no ref has that name.
        const plain = rest.filter(a => !a.startsWith('-'));
        if (plain.length > 1) specs = plain.slice(1);
        else if (plain.length === 1 && !rest.some(a => /^-[a-zA-Z]*[bB]/.test(a)) && stat(paths.path.resolve(dir, plain[0]))) specs = plain;
      }
    }
    if (!specs?.length || !hasGitRepo(dir)) continue;
    let out;
    try {
      out = execFileSync('git', ['-c', 'core.quotepath=off', 'status', '--porcelain', '--untracked-files=no', '--', ...specs],
        { cwd: dir, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
    } catch {
      return `git ${sub} ${specs.join(' ')} (could not check for local changes)`;
    }
    const changed = out.split(/\r?\n/).filter(Boolean).map(line => line.slice(3));
    if (changed.length) return `git ${sub} ${specs.join(' ')} (discards uncommitted changes in ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', ...' : ''})`;
  }
  return '';
}

function findGitCommitTargets(command, paths) {
  const targets = [];
  const commitTakesArg = new Set(['-m', '--message', '-F', '--file', '-C', '--reuse-message', '-c', '--reedit-message', '-t', '--template', '--author', '--date', '--cleanup', '--fixup', '--squash', '--trailer']);
  const shortTakesArg = new Set(['m', 'F', 'C', 'c', 't']);
  for (const { dir: repoDir, args, i } of gitCalls(command, paths)) {
    if (args[i] !== 'commit') continue;
    let dryRun = false;
    let includeTracked = false;
    let afterDash = false;
    const pathspecs = [];
    for (let j = i + 1; j < args.length; j++) {
      const arg = args[j];
      if (afterDash) { pathspecs.push(arg); continue; }
      if (arg === '--') { afterDash = true; continue; }
      if (arg === '--dry-run') { dryRun = true; continue; }
      if (arg === '--all') { includeTracked = true; continue; }
      if (commitTakesArg.has(arg)) { j++; continue; }
      if (arg.startsWith('--')) continue;
      if (/^-[a-zA-Z]+$/.test(arg)) {
        const chars = arg.slice(1);
        for (let ci = 0; ci < chars.length; ci++) {
          if (shortTakesArg.has(chars[ci])) {
            if (ci === chars.length - 1) j++;
            break;
          }
          if (chars[ci] === 'a') includeTracked = true;
        }
        continue;
      }
      if (!arg.startsWith('-')) pathspecs.push(arg);
    }
    if (!dryRun) targets.push({ dir: repoDir, includeTracked, pathspecs });
  }
  return targets;
}

function scanStagedSecrets(dir, opts = {}) {
  const ruleCount = COMMIT_SECRET_PATTERNS.length + 1;
  if (!hasGitRepo(dir)) return { status: 'cannot-decide', reason: 'not a git repository', findings: [], filesScanned: 0, rules: ruleCount };
  const gitOpts = { cwd: dir, encoding: 'utf8', timeout: 2000, maxBuffer: 10 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
  const runGit = (args) => execFileSync('git', ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', ...args], gitOpts);
  const files = new Set();
  const diffs = [];
  try {
    for (const f of runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR']).split(/\r?\n/).filter(Boolean)) files.add(f);
    diffs.push(runGit(['diff', '--cached', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', '--diff-filter=ACMR']));
    if (opts.includeTracked) {
      for (const f of runGit(['diff', '--name-only', '--diff-filter=ACMR']).split(/\r?\n/).filter(Boolean)) files.add(f);
      diffs.push(runGit(['diff', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', '--diff-filter=ACMR']));
    }
  } catch (e) {
    return { status: 'cannot-decide', reason: e.code || String(e.message || 'git diff failed').split(/\r?\n/)[0], findings: [], filesScanned: 0, rules: ruleCount };
  }
  if (!opts.includeTracked && opts.pathspecs?.length) {
    try {
      for (const f of runGit(['diff', '--name-only', '--diff-filter=ACMR', '--', ...opts.pathspecs]).split(/\r?\n/).filter(Boolean)) files.add(f);
      diffs.push(runGit(['diff', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', '--diff-filter=ACMR', '--', ...opts.pathspecs]));
    } catch { /* keep --cached findings intact when a pathspec is invalid or outside the repo */ }
  }
  const seen = new Set();
  const findings = [];
  const add = (file, rule) => {
    const key = `${file}\0${rule}`;
    if (!seen.has(key)) { seen.add(key); findings.push({ file, rule }); }
  };
  for (const file of files) {
    if (isSecret(file)) add(file, 'secret-file');
  }
  for (const diff of diffs) secretsInDiff(diff, add);
  return { status: findings.length ? 'findings' : 'clean', findings, filesScanned: files.size, rules: ruleCount };
}
function secretsInDiff(diff, add) {
  let current = '';
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) { current = line.slice(6); continue; }
    if (line.startsWith('+++ ')) { current = ''; continue; }
    if (!current || !line.startsWith('+')) continue;
    const body = line.slice(1);
    for (const [name, re] of COMMIT_SECRET_PATTERNS) {
      if (re.test(body)) add(current, name);
    }
  }
}

// Repos a `git push` sends from; a dry run or a branch delete (-d, --delete, only ":branch" refspecs) sends no content.
function findGitPushTargets(command, paths) {
  return gitCalls(command, paths)
    .filter(({ args, i }) => {
      if (args[i] !== 'push') return false;
      const rest = args.slice(i + 1);
      if (rest.some(a => a === '--dry-run' || a === '--delete' || /^-[a-zA-Z]*[nd][a-zA-Z]*$/.test(a))) return false;
      const refspecs = rest.filter(a => !a.startsWith('-')).slice(1);
      return !(refspecs.length && refspecs.every(r => r.startsWith(':')));
    })
    .map(({ dir }) => ({ dir }));
}
// Commits a push would publish (reachable from HEAD, on no remote yet): added lines, secret file names and commit messages.
// Catches what the commit-time scan missed: rebased or cherry-picked commits, commits made outside the guard, keys in messages.
// shortcut: scans HEAD's unpushed commits, not other refs a refspec may name (git push origin other-branch); cap 200 commits.
function scanPushSecrets(dir) {
  const ruleCount = COMMIT_SECRET_PATTERNS.length + 1;
  if (!hasGitRepo(dir)) return { status: 'cannot-decide', reason: 'not a git repository', findings: [], rules: ruleCount };
  const gitOpts = { cwd: dir, encoding: 'utf8', timeout: 3000, maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
  const range = ['HEAD', '--not', '--remotes', '-n', '200'];
  const runGit = (args) => execFileSync('git', ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', ...args], gitOpts);
  const seen = new Set();
  const findings = [];
  const add = (file, rule) => {
    const key = `${file}\0${rule}`;
    if (!seen.has(key)) { seen.add(key); findings.push({ file, rule }); }
  };
  try {
    secretsInDiff(runGit(['log', ...range, '-p', '--format=', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', '--diff-filter=ACMR']), add);
    for (const f of runGit(['log', ...range, '--format=', '--name-only', '--diff-filter=ACMR']).split(/\r?\n/).filter(Boolean)) {
      if (isSecret(f)) add(f, 'secret-file');
    }
    const messages = runGit(['log', ...range, '--format=%B']);
    for (const [name, re] of COMMIT_SECRET_PATTERNS) if (re.test(messages)) add('commit message', name);
  } catch (e) {
    return { status: 'cannot-decide', reason: e.code || String(e.message || 'git log failed').split(/\r?\n/)[0], findings: [], rules: ruleCount };
  }
  return { status: findings.length ? 'findings' : 'clean', findings, rules: ruleCount };
}

// The default branch a `git push` would update, or ''. What it cannot tell (no repo, detached HEAD, $var) passes: it prevents accidents, it is no sandbox.
// shortcut: remote.<name>.push, push.default=matching, `git subtree push` and a switch outside a nested shell are not followed.
function defaultBranchPush(command, paths) {
  const text = command
    .replace(/@(['"])\r?\n[\s\S]*?\n\1@/g, '""') // PowerShell here-string: an apostrophe inside would end the quote early
    .replace(/"?\$?\(\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD)\s*[;)]"?/g, 'HEAD')
    // gitCalls wants git at the start of a command: `then git push`, `if ($?) { git push }`, `timeout 60 git push`.
    .replace(/\{(?=git\s)/g, '{ ')
    .replace(/(^|[;&|\n]\s*)(?:(?:[{!]|then|else|do|try|while|until|if|time|command|sudo|nohup|timeout\s+\S+|env(?:\s+\w+=\S+)*|\$\w+\s*=)\s+)+(?=git\s)/g, '$1').replace(/\s?\}(?=\s|$)/g, ' ;');
  // After these the folder or branch is unknown, and unknown passes. The guard's normalizer turns the `)` of a subshell into ` ;`.
  const lost = /\bgh\s+pr\s+checkout\b|\bpopd\b|\bPop-Location\b|\b(?:cd|sl|Set-Location)\s+-(?=[\s;&|]|$)|\(\s*(?:cd|pushd)\s[^()]*\s;\s*(?:&&|\|\||;|\n)\s*git\b/i.test(text);
  const switches = []; // branches earlier calls in this command switch to, latest first
  for (const { dir, args, i } of gitCalls(text, paths)) {
    const sub = args[i];
    const rest = args.slice(i + 1).filter((a, k, all) => !/^[\d*]*[<>]/.test(a) && !/^[\d*]*[<>]+$/.test(all[k - 1] || '')); // no redirects
    if (sub === 'switch' || sub === 'checkout') {
      const create = rest.findIndex(a => /^(?:-[a-zA-Z]*[cCbB]|--create|--force-create)$/.test(a));
      const attached = rest.map(a => a.match(/^--(?:force-)?create=(.+)$/)?.[1]).find(Boolean);
      const plain = rest.filter(a => !a.startsWith('-'));
      const hasPaths = rest.includes('--') && rest.indexOf('--') < rest.length - 1;
      if (attached || rest.includes('-')) switches.unshift({ dir, branch: attached || '' });
      else if (create >= 0) switches.unshift({ dir, branch: rest[create + 1] || '' });
      else if (plain.length === 1 && !hasPaths && (sub === 'switch' || !stat(paths.path.resolve(dir, plain[0])))) switches.unshift({ dir, branch: plain[0] });
      continue;
    }
    if ((sub === 'branch' && rest.some(a => /^(?:-[mM]|--move)$/.test(a))) || (sub === 'stash' && rest[0] === 'branch')) switches.unshift({ dir, branch: '' });
    if (sub !== 'push' || rest.some(a => a === '--dry-run' || /^-[^-o]*n/.test(a))) continue;
    const named = [];
    for (let j = 0; j < rest.length; j++) {
      if (/^(?:-o|--push-option|--receive-pack|--exec|--repo)$/.test(rest[j])) j++;
      else if (!rest[j].startsWith('-')) named.push(rest[j]);
    }
    const [remote = 'origin', ...refspecs] = named;
    if (rest.some(a => /^--(?:all|branches|mirror)$/.test(a))) return 'all branches';
    if (!refspecs.length && rest.includes('--tags')) continue;
    const gitIn = (cwd, ...gitArgs) => {
      if (!hasGitRepo(cwd)) return '';
      try { return execFileSync('git', gitArgs, { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
    };
    const git = (...gitArgs) => gitIn(dir, ...gitArgs);
    const sameCheckout = other => other === dir || gitIn(other, 'rev-parse', '--show-toplevel') === git('rev-parse', '--show-toplevel');
    const current = () => (lost ? '' : (switches.find(s => sameCheckout(s.dir)) || { branch: git('branch', '--show-current') }).branch);
    const destination = refspec => {
      const ref = refspec.replace(/^\+/, '');
      if (ref === ':') return '*';
      const name = ref.slice(ref.indexOf(':') + 1).replace(/^(?:refs\/)?heads\//, '');
      return name === 'HEAD' || name === '@' ? current() : name;
    };
    const implicit = () => {
      const branch = current();
      return branch && (git('rev-parse', '--abbrev-ref', `${branch}@{push}`).replace(/^[^/]+\//, '') || branch);
    };
    const names = (refspecs.length ? refspecs.map(destination) : [implicit()]).filter(Boolean);
    if (names.some(n => n === '*' || n === 'refs/*')) return 'all branches';
    const found = names.find(n => n === 'main' || n === 'master');
    if (found) return found;
    const head = names.length ? git('symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`).slice(remote.length + 1) : '';
    if (head && names.includes(head)) return head;
  }
  return '';
}

module.exports = { writeTargets, writesUnity, unityTarget, OFFICE_BINARY, dbWipe, deploys, blockOn, deletesRoot, guardPaths, uploadDetails, stat, robocopyPurgeTarget, copyWrites, shellWrites, DATA_OUTPUT, OFFICE_OUTPUT, outputFiles, pathInside, unitySceneChange, findGitCommitTargets, scanStagedSecrets, findGitPushTargets, scanPushSecrets, discardedChanges, defaultBranchPush };
