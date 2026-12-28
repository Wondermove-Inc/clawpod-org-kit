import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const PANES = fileURLToPath(new URL('./panes.mjs', import.meta.url));
const SAMPLE = fileURLToPath(new URL('../orgs/notice-team/org.json', import.meta.url));

/** A stand-in for herdr or rex: it logs what reaches the colleague, who is waiting for the lead at the first try. */
function withFake(name, script, run) {
  const dir = mkdtempSync(join(tmpdir(), 'panes-'));
  try {
    writeFileSync(join(dir, name), `#!/bin/sh\ncd '${dir}'\n${script}`);
    chmodSync(join(dir, name), 0o755);
    cpSync(SAMPLE, join(dir, 'org.json'));
    const cwd = join(dir, 'panes', 'nora');
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(cwd, 'message.md'), '초안 "부탁"합니다\n$(둘째 줄)\n');
    run({ cwd, log: () => readFileSync(join(dir, 'log'), 'utf8'), env: { PATH: `${dir}:${process.env.PATH}` } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const TEXT = 'From nora:\n초안 "부탁"합니다\n$(둘째 줄)';

test('in Herdr a message waits for a colleague who is asking the lead, and arrives once and whole', () => withFake('herdr', `
if [ ! -f asked ]; then touch asked; echo '{"error":{"code":"agent_blocked"}}' >&2; exit 1; fi
printf '%s' "$4" >> log; echo '{"result":{}}'`, ({ cwd, log, env }) => {
  execFileSync(process.execPath, [PANES, 'send', 'leo', 'message.md'], { cwd, env: { ...env, HERDR_ENV: '1' } });
  assert.equal(log(), TEXT);
}));

test('in Rex nothing is typed into a pane that is asking the lead', () => withFake('rex', `
case "$1" in
  block) if [ -f asked ]; then s=idle; else touch asked; s=blocked; fi; echo "{\\"records\\":[{\\"state\\":\\"$s\\"}]}";;
  send) [ -f asked ] && cat >> log;;
  send-key) printf '<%s>' "$4" >> log;;
esac`, ({ cwd, log, env }) => {
  execFileSync(process.execPath, [PANES, 'send', 'leo', 'message.md'], { cwd, env: { ...env, HERDR_ENV: '', REX_BLOCK: 'x' } });
  assert.equal(log(), `${TEXT}<enter>`);
}));

test('a bot cannot message a pane outside its organization', () => withFake('herdr', 'touch log', ({ cwd, log, env }) => {
  const { status, stderr } = spawnSync(process.execPath, [PANES, 'send', 'someone', 'message.md'], { cwd, env: { ...env, HERDR_ENV: '1' }, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /not a colleague/);
  assert.throws(log);
}));

test('in Herdr a bot whose start was swallowed by the shell is started once more', () => withFake('herdr', `
case "$1 $2" in
  'agent list') echo '{"result":{"agents":[]}}';;
  'tab create') echo '{"result":{"root_pane":{"pane_id":"p"}}}';;
  'pane split') echo '{"result":{"pane":{"pane_id":"q"}}}';;
  'agent start') echo "$3" >> log; if [ ! -f asked ]; then touch asked; echo '{"error":{"code":"timeout"}}' >&2; exit 1; fi; echo '{"result":{}}';;
esac`, ({ cwd, log, env }) => {
  const org = join(cwd, '..', '..');
  cpSync(fileURLToPath(new URL('../orgs/notice-team/prose', import.meta.url)), join(org, 'prose'), { recursive: true });
  execFileSync(process.execPath, [PANES, 'open', org], { env: { ...env, HERDR_ENV: '1', HERDR_WORKSPACE_ID: 'w' } });
  assert.equal(log(), 'nora\nnora\nleo\nivy\n');
}));
