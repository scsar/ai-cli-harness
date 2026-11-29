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
const hasScript = (groups, name) =>
  (groups || []).some((g) => (g.hooks || [g]).some((h) => String(h.command || '').includes(name)));
const hasReminder = (groups) => hasScript(groups, 'harness-reminder.js');
// Built here, not in PowerShell: PS 5.1 strips embedded quotes from native-command args,
// which breaks paths with spaces. a1 = path to the hook script, a2 = host name.
const hookCommand = () => `node "${a1.replace(/\\/g, '/')}" ${a2}`;

const ops = {
  // Claude settings.json / Codex hooks.json: hooks.UserPromptSubmit[] group
  'prompt-hook': () => {
    const j = readJson();
    j.hooks = j.hooks || {};
    const list = (j.hooks.UserPromptSubmit = j.hooks.UserPromptSubmit || []);
    if (hasReminder(list)) return finish(false, 'reminder hook');
    list.push({ hooks: [{ type: 'command', command: hookCommand(), timeout: 10 }] });
    finish(true, 'reminder hook', j);
  },
  // agy hooks.json: named hook with PreInvocation
  'agy-hook': () => {
    const j = readJson();
    if (j['harness-reminder'] && hasReminder(j['harness-reminder'].PreInvocation)) return finish(false, 'reminder hook');
    j['harness-reminder'] = { PreInvocation: [{ type: 'command', command: hookCommand(), timeout: 10 }] };
    finish(true, 'reminder hook', j);
  },
  // Claude settings.json / Codex hooks.json: hooks.PreToolUse[] guard group, placed first
  'guard-hook': () => {
    const j = readJson();
    j.hooks = j.hooks || {};
    const list = (j.hooks.PreToolUse = j.hooks.PreToolUse || []);
    const matcher = 'Bash|PowerShell|Edit|Write|MultiEdit|Read'; // Read: secret-file guard
    const found = list.find((g) => hasScript([g], 'guard-hook.js'));
    if (found) {
      // Upgrade only the matcher an older install wrote; a matcher the user changed is kept.
      if (a2 === 'claude' && found.matcher === 'Bash|PowerShell|Edit|Write|MultiEdit') {
        found.matcher = matcher;
        return finish(true, 'guard hook matcher +Read', j);
      }
      return finish(false, 'guard hook');
    }
    const group = { hooks: [{ type: 'command', command: hookCommand(), timeout: 10 }] };
    if (a2 === 'claude') group.matcher = matcher;
    list.unshift(group);
    finish(true, 'guard hook', j);
  },
  // agy hooks.json: named group with PreToolUse
  'agy-guard': () => {
    const j = readJson();
    if (j['harness-guard'] && hasScript(j['harness-guard'].PreToolUse, 'guard-hook.js')) return finish(false, 'guard hook');
    j['harness-guard'] = { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: hookCommand(), timeout: 10 }] }] };
    finish(true, 'guard hook', j);
  },
  // Uninstall: drop every hook that runs harness-reminder.js or guard-hook.js (Claude/Codex hooks.*, agy named groups).
  // Other hooks stay; a group or event list emptied by this is dropped too.
  'remove-hooks': () => {
    const j = readJson();
    const ours = (h) => /harness-reminder\.js|guard-hook\.js/.test(String(h.command || ''));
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
