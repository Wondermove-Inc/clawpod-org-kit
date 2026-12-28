import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const SEND = fileURLToPath(new URL('./rex-send.mjs', import.meta.url));

test('a message waits until the colleague is no longer asking its lead something', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rex-send-'));
  try {
    // A stand-in rex: the first status is "blocked", every later one is "idle".
    writeFileSync(join(dir, 'rex'), `#!/bin/sh
cd "${dir}"
echo "$*" >> calls
if [ "$1" = block ]; then
  if [ -f asked ]; then echo '{"records":[{"state":"idle"}]}'; else touch asked; echo '{"records":[{"state":"blocked"}]}'; fi
else cat >> typed; fi
`, { mode: 0o755 });
    writeFileSync(join(dir, 'message.md'), 'From nora:\nhello\n');
    execFileSync(process.execPath, [SEND, 'leo', join(dir, 'message.md')], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
    const status = 'block call -b leo program_status';
    assert.deepEqual(readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n'), [status, status, 'send -b leo', 'send-key -b leo enter']);
    assert.equal(readFileSync(join(dir, 'typed'), 'utf8'), 'From nora:\nhello');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
