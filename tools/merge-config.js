// Idempotent config merges for install.ps1. Adds entries, never removes existing ones (except remove-hooks, for uninstall).
// Usage: node merge-config.js <op> <file> [args...] [--dry-run]
// Prints one line: "changed: <file> (<what>)" or "unchanged: <file> (<what>)".
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const [op, file, a1, a2] = args.filter((x) => x !== '--dry-run');

const readJson = () => {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  return raw.trim() ? JSON.parse(raw) : {};
};
const writeText = (text) => {
  if (dry) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
};
const finish = (changed, what, obj) => {
  if (changed && obj !== undefined) writeText(JSON.stringify(obj, null, 2) + '\n');
  console.log(`${changed ? (dry ? 'would change' : 'changed') : 'unchanged'}: ${file} (${what})`);
};
// Our script as a whole file name, so a user's my-guard-hook.js is never taken for ours.
const runs = (h, name) => new RegExp(`(^|[\\\\/"'\\s])${name.replace('.', '\\.')}(["'\\s]|$)`).test(String(h.command || ''));
const hasScript = (groups, name) => (groups || []).some((g) => (g.hooks || [g]).some((h) => runs(h, name)));
const hasReminder = (groups) => hasScript(groups, 'harness-reminder.js');
// Reinstall from another folder (or a moved home): point our existing hook at the new script path.
const fixCommand = (groups, name, cmd) => {
  let changed = false;
  for (const g of groups || []) for (const h of g.hooks || [g]) {
    if (runs(h, name) && h.command !== cmd) { h.command = cmd; changed = true; }
  }
  return changed;
};
// Built here, not in PowerShell: PS 5.1 strips embedded quotes from native-command args,
// which breaks paths with spaces. a1 = path to the hook script, a2 = host name.
const hookCommand = () => `node "${a1.replace(/\\/g, '/')}" ${a2}`;

// -Strict: Claude-native deny rules, enforced by Claude itself (also for cat/head/tail/sed/tee and > targets in Bash).
// Deny beats allow, so .env.example is denied too in strict mode.
const STRICT_DENY = [
  'Read(//**/.env)', 'Read(//**/.env.*)', 'Read(//**/*.pem)', 'Read(//**/*.key)', 'Read(~/.ssh/**)',
  'Read(//**/credentials*.json)', 'Read(//**/.npmrc)', 'Read(//**/.pypirc)',
  'Edit(//**/*.unity)', 'Edit(//**/*.prefab)', 'Edit(//**/*.asset)', 'Edit(//**/*.meta)',
  'Bash(git push --force *)', 'Bash(git push -f *)', 'Bash(git reset --hard *)', 'Bash(git commit --no-verify *)',
];
// a1 = record file: the rules this harness added, so uninstall removes only those (never a rule the user had).
const readRecord = () => (fs.existsSync(a1) ? JSON.parse(fs.readFileSync(a1, 'utf8').replace(/^\uFEFF/, '')).added || [] : []);

const ops = {
  // Claude settings.json / Codex hooks.json: hooks.UserPromptSubmit[] group
  'prompt-hook': () => {
    const j = readJson();
    j.hooks = j.hooks || {};
    const list = (j.hooks.UserPromptSubmit = j.hooks.UserPromptSubmit || []);
    if (hasReminder(list)) { const c = fixCommand(list, 'harness-reminder.js', hookCommand()); return finish(c, `reminder hook${c ? ' path updated' : ''}`, j); }
    list.push({ hooks: [{ type: 'command', command: hookCommand(), timeout: 10 }] });
    finish(true, 'reminder hook', j);
  },
  // Claude settings.json / Codex hooks.json: hooks.SessionStart[] group, after compaction only (reminder + task state)
  'compact-hook': () => {
    const j = readJson();
    j.hooks = j.hooks || {};
    const list = (j.hooks.SessionStart = j.hooks.SessionStart || []);
    if (hasReminder(list)) { const c = fixCommand(list, 'harness-reminder.js', `${hookCommand()} compact`); return finish(c, `compact hook${c ? ' path updated' : ''}`, j); }
    list.push({ matcher: 'compact', hooks: [{ type: 'command', command: `${hookCommand()} compact`, timeout: 10 }] });
    finish(true, 'compact hook', j);
  },
  // agy hooks.json: named hook with PreInvocation
  'agy-hook': () => {
    const j = readJson();
    if (j['harness-reminder'] && hasReminder(j['harness-reminder'].PreInvocation)) {
      const c = fixCommand(j['harness-reminder'].PreInvocation, 'harness-reminder.js', hookCommand());
      return finish(c, `reminder hook${c ? ' path updated' : ''}`, j);
    }
    j['harness-reminder'] = { PreInvocation: [{ type: 'command', command: hookCommand(), timeout: 10 }] };
    finish(true, 'reminder hook', j);
  },
  // Claude settings.json / Codex hooks.json: hooks.PreToolUse[] guard group, placed first
  'guard-hook': () => {
    const j = readJson();
    j.hooks = j.hooks || {};
    const list = (j.hooks.PreToolUse = j.hooks.PreToolUse || []);
    const previousMatcher = 'Bash|PowerShell|Edit|Write|MultiEdit|Read|Grep';
    const sceneMatcher = previousMatcher + '|mcp__unityMCP__manage_scene';
    const menuMatcher = sceneMatcher + '|mcp__unityMCP__execute_menu_item'; // Read, Grep: secret-file guard
    const matcher = menuMatcher + '|NotebookEdit';
    const found = list.find((g) => hasScript([g], 'guard-hook.js'));
    if (found) {
      const done = [];
      if (fixCommand([found], 'guard-hook.js', hookCommand())) done.push('path updated');
      // Upgrade only a matcher an older install wrote; a matcher the user changed is kept.
      if (a2 === 'claude' && ['Bash|PowerShell|Edit|Write|MultiEdit', 'Bash|PowerShell|Edit|Write|MultiEdit|Read', previousMatcher, sceneMatcher, menuMatcher].includes(found.matcher)) {
        found.matcher = matcher;
        done.push('matcher updated');
      }
      return finish(done.length > 0, ['guard hook', ...done].join(' '), j);
    }
    const group = { hooks: [{ type: 'command', command: hookCommand(), timeout: 10 }] };
    if (a2 === 'claude') group.matcher = matcher;
    list.unshift(group);
    finish(true, 'guard hook', j);
  },
  // agy hooks.json: named group with PreToolUse
  'agy-guard': () => {
    const j = readJson();
    if (j['harness-guard'] && hasScript(j['harness-guard'].PreToolUse, 'guard-hook.js')) {
      const c = fixCommand(j['harness-guard'].PreToolUse, 'guard-hook.js', hookCommand());
      return finish(c, `guard hook${c ? ' path updated' : ''}`, j);
    }
    j['harness-guard'] = { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: hookCommand(), timeout: 10 }] }] };
    finish(true, 'guard hook', j);
  },
  // Uninstall: drop every hook that runs harness-reminder.js or guard-hook.js (Claude/Codex hooks.*, agy named groups).
  // Other hooks stay; a group or event list emptied by this is dropped too.
  'remove-hooks': () => {
    const j = readJson();
    const ours = (h) => runs(h, 'harness-reminder.js') || runs(h, 'guard-hook.js');
    let n = 0;
    for (const key of ['harness-reminder', 'harness-guard']) if (key in j) { delete j[key]; n++; }
    for (const [ev, groups] of Object.entries(j.hooks || {})) {
      if (!Array.isArray(groups)) continue;
      const kept = [];
      for (const g of groups) {
        if (!Array.isArray(g.hooks)) { if (ours(g)) n++; else kept.push(g); continue; }
        const hs = g.hooks.filter((h) => !ours(h));
        n += g.hooks.length - hs.length;
        if (hs.length) kept.push(hs.length === g.hooks.length ? g : { ...g, hooks: hs });
      }
      if (kept.length) j.hooks[ev] = kept; else delete j.hooks[ev];
    }
    if (n && j.hooks && !Object.keys(j.hooks).length) delete j.hooks;
    finish(n > 0, `removed ${n} harness hook(s)`, j);
  },
  'strict-deny': () => {
    const j = readJson();
    const deny = ((j.permissions = j.permissions || {}).deny = j.permissions.deny || []);
    const added = STRICT_DENY.filter((r) => !deny.includes(r));
    deny.push(...added);
    if (added.length && !dry) fs.writeFileSync(a1, JSON.stringify({ added: [...new Set([...readRecord(), ...added])] }, null, 2) + '\n', 'utf8');
    finish(added.length > 0, `strict deny rules added: ${added.length}`, j);
  },
  'remove-strict': () => {
    const ours = readRecord(), j = readJson();
    const deny = (j.permissions || {}).deny || [];
    const kept = deny.filter((r) => !ours.includes(r));
    if (kept.length < deny.length) {
      j.permissions.deny = kept;
      if (!kept.length) delete j.permissions.deny;
      if (!Object.keys(j.permissions).length) delete j.permissions;
    }
    finish(kept.length < deny.length, `strict deny rules removed: ${deny.length - kept.length}`, j);
  },
  // agy settings.json: fewer needless prompts. Fills missing keys only; existing values are kept and reported.
  'agy-defaults': () => {
    const j = readJson();
    const want = {
      toolPermission: 'proceed-in-sandbox', // commands run without a prompt inside the terminal sandbox
      enableTerminalSandbox: true,
      agentMode: 'accept-edits', // workspace edits auto-approved; never "auto" (not allowed on business accounts)
      artifactReviewPolicy: 'always-proceed', // the harness already asks for plan approval in chat
      notifications: true,
    };
    const set = [], kept = [];
    for (const [k, v] of Object.entries(want)) {
      if (!(k in j)) { j[k] = v; set.push(k); }
      else if (j[k] !== v) kept.push(`${k}=${JSON.stringify(j[k])}`);
    }
    finish(set.length > 0, `agy defaults set: ${set.join(', ') || 'none'}${kept.length ? `; kept existing: ${kept.join(', ')}` : ''}`, j);
  },
};

if (!ops[op]) { console.error(`unknown op: ${op}`); process.exit(2); }
try { ops[op](); } catch (e) { console.error(`merge-config ${op} ${file}: ${e.message}`); process.exit(1); }
