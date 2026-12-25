const { ruleOn } = require('./settings');
const { hasOpaqueExec, UNITY_EXT, PS_WRITE, SED_INPLACE, GIT_RISKY, patchPaths, PATCH_REPLACES, isSecret, glueQuoted, readsSecret, scan, dropProse, dropProseKeepPaths, RUNS_GUARD_SWITCH, isHarnessFile, normalize } = require('./shell');
const { writeTargets, writesUnity, unityTarget, OFFICE_BINARY, dbWipe, deploys, blockOn, deletesRoot, guardPaths, uploadDetails, stat, robocopyPurgeTarget, copyWrites, shellWrites, DATA_OUTPUT, OFFICE_OUTPUT, outputFiles, pathInside, unitySceneChange, findGitCommitTargets, scanStagedSecrets, findGitPushTargets, scanPushSecrets, discardedChanges, defaultBranchPush } = require('./checks');
const { maskSecrets } = require('./log');
// A | inside quotes is regex alternation (rg 'a|AI-CLI-Harness.exe'), not a pipe; nested shells are scanned on their own.
const quotedPipesOff = (c) => c.replace(/(["'])(?:(?!\1).)*\1/g, (m) => m.replace(/\|/g, ' '));

// Claude permission modes in which an "ask" is approved without showing the user a prompt (auto mode's classifier,
// or no prompts at all): there an ask protects nothing, so it becomes a deny.
const NO_PROMPT_MODES = new Set(['auto', 'dontAsk', 'bypassPermissions']);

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
    if (on('ps-write') && n.ps && PS_WRITE.test(n.cmd, n.bashOuter))
      return ['deny', 'Harness: never write code/text files through PowerShell (Set-Content/Out-File/>) - it corrupts Korean text (PowerShell 5.1 > writes UTF-16). Use the Edit/Write tools, or run the program through cmd so the bytes stay as they are: cmd /c "python gen.py > out.csv".', 'ps-write'];
    // every shell: Git's sed is on PATH for PowerShell too
    if (on('sed-inplace') && scan(n.cmd, (c) => SED_INPLACE.test(dropProse(c, true))))
      return ['deny', 'Harness: no `sed -i` - it converts CRLF files to LF. Use the Edit tool (or Python with explicit binary/newline handling).', 'sed-inplace'];
  }
  if (on('office-binary') && blockOn(opts, 'office') && (n.writePaths || []).some((p) => OFFICE_BINARY.test(p)))
    return ['deny', 'Harness: Office/HWP/PDF files are binary; a text edit corrupts them. Write a script (e.g. python-docx, openpyxl) that saves a new copy.', 'office-binary'];
  if (on('unity-file') && blockOn(opts, 'unity') && ((n.cmd && scan(n.cmd, (c) => writesUnity(c, input.cwd), dropProseKeepPaths)) || (n.writePaths || []).some((p) => unityTarget(p, input.cwd))))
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
      if (scan(n.cmd, (c) => re.test(dropProse(c, true)))) return [ask, `Harness: ${name} needs explicit user approval for this specific action.${self}`, 'git-risky'];
    }
    if (/\bgit\b/i.test(n.cmd)) {
      const paths = guardPaths(input);
      let found = '';
      scan(n.cmd, c => { found = found || discardedChanges(c, paths); return false; }, c => c);
      if (found) return [ask, maskSecrets(`Harness: ${found} needs explicit user approval for this specific action.${self}`), 'git-risky'];
    }
  }
  if (on('harness-self') && ((n.writePaths || []).some(isHarnessFile) || (n.cmd && scan(n.cmd, (c) => writeTargets(c, true).some(isHarnessFile) || RUNS_GUARD_SWITCH.test(quotedPipesOff(c)), dropProseKeepPaths))))
    return [ask, `Harness: this file keeps the harness hooks and rules working. Changing it needs explicit user approval for this specific file; personal rules go in ~/.claude/CLAUDE.local.md, settings changes through the installer.${self}`, 'harness-self'];
  if (blockOn(opts, 'web') && n.cmd) {
    if (on('db-destructive') && (dbWipe(n.cmd) || scan(n.cmd, dbWipe)))
      return [ask, `Harness: this command can wipe a database. Print which database it targets and get explicit user approval for this specific command.${self}`, 'db-destructive'];
    if (on('deploy') && scan(n.cmd, (c) => deploys(dropProse(c, true))))
      return [ask, `Harness: production deploy or package publish needs explicit user approval for this specific command.${self}`, 'deploy'];
  }
  if (on('secret-read') && ((n.cmd && scan(n.cmd, readsSecret, glueQuoted)) || (n.readPaths || []).some(isSecret)))
    return [ask, `Harness: reading a secret file (.env, private key, credentials) needs explicit user approval for this specific file.${self}`, 'secret-read'];
  if (on('opaque-exec') && n.cmd && scan(n.cmd, hasOpaqueExec, (c) => c))
    return [ask, `Harness: this runs code the guard cannot read (eval/iex of a variable or command output, or a download or decoded stream piped into a shell). Show the exact code first and get explicit user approval for this specific command.${self}`, 'opaque-exec'];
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
  if (on('secret-commit') && n.cmd && /\bgit\b/i.test(n.cmd)) {
    const paths = guardPaths(input);
    const commitTargets = [];
    scan(n.cmd, c => { commitTargets.push(...findGitCommitTargets(c, paths)); return false; }, c => c);
    for (const target of commitTargets) {
      const res = scanStagedSecrets(target.dir, { includeTracked: target.includeTracked, pathspecs: target.pathspecs });
      if (res.status === 'findings') {
        const list = res.findings.slice(0, 4).map(f => `${f.file} (${f.rule})`).join(', ');
        const more = res.findings.length > 4 ? ` (+${res.findings.length - 4} more)` : '';
        return [ask, `Harness: possible secret in staged commit: ${list}${more}. Remove it before committing or confirm this commit explicitly.${self}`, 'secret-commit'];
      }
    }
    const pushTargets = [];
    scan(n.cmd, c => { pushTargets.push(...findGitPushTargets(c, paths)); return false; }, c => c);
    for (const target of pushTargets) {
      const res = scanPushSecrets(target.dir);
      if (res.status === 'findings') {
        const list = res.findings.slice(0, 4).map(f => `${f.file} (${f.rule})`).join(', ');
        const more = res.findings.length > 4 ? ` (+${res.findings.length - 4} more)` : '';
        return [ask, `Harness: possible secret in commits this push would publish: ${list}${more}. Remove it from history before pushing or confirm this push explicitly.${self}`, 'secret-commit'];
      }
    }
  }
  if (on('main-push') && n.cmd && /\bgit\b/i.test(n.cmd)) {
    const paths = guardPaths(input);
    let found = '';
    scan(n.cmd, c => { found = found || defaultBranchPush(c, paths); return false; }, c => c);
    if (found) return [ask, maskSecrets(`Harness: this push updates the default branch (${found}). Push a work branch and open a pull request instead, or get explicit user approval for this specific push.${self} Only if the user asks to allow this permanently, add the line \`<!-- allow default branch push -->\` to ~/.claude/CLAUDE.local.md; never add it on your own initiative.`), 'main-push'];
  }
  return null;
}

module.exports = { decide };
