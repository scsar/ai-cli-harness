// Re-inject the harness reminder each turn so long sessions do not drift.
// Usage: node harness-reminder.js <claude|codex|agy>
// Never fails the host: on any error it prints {} and logs to stderr.
const fs = require('fs');
const path = require('path');

const host = process.argv[2];
const fail = (msg) => { process.stderr.write(`harness-reminder: ${msg}\n`); process.stdout.write('{}'); };

if (!['claude', 'codex', 'agy'].includes(host)) {
  fail(`unknown host "${host}"`);
} else {
  let input = {};
  let text = '';
  try {
    const raw = fs.readFileSync(0, 'utf8').replace(/^﻿/, '');
    if (raw.trim()) input = JSON.parse(raw);
  } catch (e) { process.stderr.write(`harness-reminder: bad stdin JSON (${e.message})\n`); }
  try { text = fs.readFileSync(path.join(__dirname, 'harness-reminder.md'), 'utf8'); }
  catch (e) { fail(`cannot read harness-reminder.md (${e.message})`); }

  if (text) {
    let out = {};
    if (host === 'agy') {
      // PreInvocation fires before every model call and injected steps persist:
      // inject on the turn's first call only. Missing field = unknown -> inject.
      const n = input.invocationNum;
      if (n === undefined || n === null || Number(n) === 0) {
        out = { injectSteps: [{ systemMessage: { systemMessage: text } }] };
      }
    } else {
      out = { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } };
    }
    process.stdout.write(JSON.stringify(out));
  }
}
