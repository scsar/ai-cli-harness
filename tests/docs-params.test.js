// README "고급: 명령줄 옵션" vs each script's param(): every user option is documented, every documented option exists.
// Run: node tests/docs-params.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const section = readme.split(/^## 고급: 명령줄 옵션/m)[1].split(/^#{2,3} /m)[0];
const COMMON = ['WhatIf', 'Confirm', 'Verbose'];

// Not for users: -HomeDir is for tests; the rest are passed by the install window or the Windows app (app/HarnessApp.cs).
const SCRIPTS = {
  'install.ps1': ['HomeDir', 'InstallMissingNode', 'InstallMissingClaude'],
  'restore.ps1': ['HomeDir'],
  'uninstall.ps1': ['HomeDir'],
  'guard-settings.ps1': ['HomeDir', 'ProtectedFolders', 'List'],
  'harness/sync-harness.ps1': ['HomeDir'],
  'harness/update-harness.ps1': ['HomeDir', 'Expect'],
};

let total = 0;
for (const [script, internal] of Object.entries(SCRIPTS)) {
  const src = fs.readFileSync(path.join(root, script), 'utf8');
  // Multi-line block closes on a line of its own (a comment inside may end with ")"); else a one-line param(...).
  const block = /^param\(\r?\n([\s\S]*?)^\)/m.exec(src) || /^param\((.*)\)\s*(?:#.*)?$/m.exec(src);
  assert.ok(block, `${script} has a param() block`);
  const params = [...block[1].matchAll(/(?:\]|\(|,)\s*\$([A-Za-z]+)/g)].map(m => m[1]);
  assert.ok(params.length, `${script}: params parsed`);
  for (const p of internal) assert.ok(params.includes(p), `internal list is stale: ${script} has no -${p}`);

  // Options on the README lines that run this script, comments included ("-Yes: ...", "-On으로").
  const name = path.basename(script).replace('.', '\\.');
  const documented = new Set([...section.matchAll(new RegExp(`^.*${name}.*$`, 'gm'))]
    .flatMap(m => [...m[0].matchAll(/(?:^|[\s(])-([A-Za-z]+)/g)].map(x => x[1])).filter(o => o !== 'ExecutionPolicy' && o !== 'File'));

  const missing = params.filter(p => !internal.includes(p) && !documented.has(p));
  assert.deepStrictEqual(missing, [], `${script} options missing from README "고급: 명령줄 옵션": -${missing.join(', -')}`);
  const unknown = [...documented].filter(p => !params.includes(p) && !COMMON.includes(p));
  assert.deepStrictEqual(unknown, [], `README documents options ${script} does not have: -${unknown.join(', -')}`);
  total += params.length;
}
console.log(`docs-params: OK (${Object.keys(SCRIPTS).length} scripts, ${total} params)`);
