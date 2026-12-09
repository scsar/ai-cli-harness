// Warn when Codex has not trusted our hooks: Codex silently skips untrusted or modified hooks.
// Asks the local Codex app-server (hooks/list); never sends a prompt. Never fails the caller.
// Usage: node check-codex-hooks.js <home dir>     |  node check-codex-hooks.js --self-test
const OURS = ['harness-reminder.js', 'guard-hook.js'];

// One output line per problem; [] when every hook of ours is trusted and enabled.
function problems(hooks) {
  const out = [];
  // hooks.json registration is checked by sync-harness.ps1; Codex listing none of ours means it does not load them.
  if (!OURS.some((name) => hooks.some((h) => String(h.command || '').includes(name)))) {
    return ['WARN codex lists none of the harness hooks - run codex, check /hooks, then run the check again'];
  }
  for (const name of OURS) {
    const mine = hooks.filter((h) => String(h.command || '').includes(name));
    if (!mine.length) continue; // registration itself is checked by sync-harness.ps1
    for (const h of mine) {
      if (!['trusted', 'managed'].includes(h.trustStatus)) out.push(`WARN codex hook not trusted (${h.trustStatus}): ${name} - run codex and approve the hooks`);
      else if (h.enabled === false) out.push(`WARN codex hook disabled: ${name} - enable it in codex /hooks`);
    }
  }
  return out;
}

function selfTest() {
  const assert = require('assert');
  const h = (command, trustStatus, enabled = true) => ({ command, trustStatus, enabled });
  assert.deepStrictEqual(problems([h('node "C:/x/guard-hook.js" codex', 'trusted'), h('node x/harness-reminder.js codex', 'managed')]), []);
  assert.match(problems([h('node "C:/x/guard-hook.js" codex', 'untrusted')])[0], /not trusted \(untrusted\): guard-hook\.js/);
  assert.match(problems([h('node x/harness-reminder.js codex', 'modified')])[0], /not trusted \(modified\): harness-reminder\.js/);
  assert.match(problems([h('node x/guard-hook.js codex', 'trusted', false)])[0], /disabled: guard-hook\.js/);
  assert.deepStrictEqual(problems([h('C:/orca/codex-hook.cmd', 'untrusted'), h('node x/guard-hook.js codex', 'trusted')]), [], 'other hooks are not ours');
  assert.match(problems([])[0], /lists none of the harness hooks/, 'empty list is not "trusted"');
  assert.match(problems([h('C:/orca/codex-hook.cmd', 'trusted')])[0], /lists none/, 'only other hooks listed');
  console.log('check-codex-hooks: 7 cases OK');
}

function check(homeDir) {
  const { spawn } = require('child_process');
  const path = require('path');
  const env = { ...process.env, CODEX_HOME: path.join(homeDir, '.codex') };
  // One command string with shell: codex is a .cmd shim on Windows.
  const p = spawn('codex app-server', { shell: true, env, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '', finished = false;
  const finish = (lines) => {
    if (finished) return;
    finished = true;
    lines.forEach((l) => console.log(l));
    try { p.kill(); } catch (e) { /* already gone */ }
    process.exit(0);
  };
  const skip = (why) => finish([`note: could not check codex hook trust (${why})`]);
  const timer = setTimeout(() => skip('no answer in 20s'), 20000);
  p.on('error', (e) => skip(e.message));
  p.on('exit', () => { clearTimeout(timer); skip('codex app-server exited'); });
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch (e) { continue; }
      if (m.id === 1) {
        p.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
        p.stdin.write(JSON.stringify({ id: 2, method: 'hooks/list', params: { cwds: [homeDir] } }) + '\n');
      } else if (m.id === 2) {
        clearTimeout(timer);
        if (m.error) return skip(`hooks/list: ${m.error.message || 'error'}`);
        const hooks = ((m.result || {}).data || []).flatMap((d) => d.hooks || []);
        const out = problems(hooks);
        finish(out.length ? out : ['codex hooks trusted']);
      }
    }
  });
  p.stdin.write(JSON.stringify({ id: 1, method: 'initialize', params: { clientInfo: { name: 'ai-cli-harness', version: '1' } } }) + '\n');
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  else check(process.argv[2] || require('os').homedir());
}
module.exports = { problems };
