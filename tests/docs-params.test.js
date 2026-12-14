// README "고급: 명령줄 옵션" vs install.ps1 param(): every user option is documented, every documented option exists.
// Run: node tests/docs-params.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const ps1 = fs.readFileSync(path.join(root, 'install.ps1'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

const block = /^param\(([\s\S]*?)^\)/m.exec(ps1);
assert.ok(block, 'install.ps1 has a param() block');
const params = [...block[1].matchAll(/\]\s*\$([A-Za-z]+)/g)].map(m => m[1]);
assert.ok(params.length >= 10, `params parsed (${params})`);

// Not for users: -HomeDir is for tests, -InstallMissing* are passed by the install window (install-ui.ps1).
const INTERNAL = ['HomeDir', 'InstallMissingNode', 'InstallMissingClaude'];
const COMMON = ['WhatIf', 'Confirm', 'Verbose'];
for (const p of INTERNAL) assert.ok(params.includes(p), `internal list is stale: install.ps1 has no -${p}`);

const section = readme.split(/^## 고급: 명령줄 옵션/m)[1].split(/^#{2,3} /m)[0];
const documented = new Set([...section.matchAll(/install\.ps1((?: [^#\n]*)?)/g)].flatMap(m => [...m[1].matchAll(/(?:^|\s)-([A-Za-z]+)/g)].map(x => x[1])));

const missing = params.filter(p => !INTERNAL.includes(p) && !documented.has(p));
assert.deepStrictEqual(missing, [], `install.ps1 options missing from README "고급: 명령줄 옵션": -${missing.join(', -')}`);
const unknown = [...documented].filter(p => !params.includes(p) && !COMMON.includes(p));
assert.deepStrictEqual(unknown, [], `README documents options install.ps1 does not have: -${unknown.join(', -')}`);
console.log(`docs-params: OK (${params.length} params, ${documented.size} documented)`);
