#!/usr/bin/env node
// Bots in Rex message each other through this. It never types into a pane that is asking its lead something,
// because the Enter that sends a message would answer "Yes" to a permission question there.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const WAIT_SECONDS = 90;
const rex = (args, input = '') => execFileSync('rex', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });

function isReady(id) {
  const { records } = JSON.parse(rex(['block', 'call', '-b', id, 'program_status']));
  return records?.length > 0 && records.every(({ state }) => state !== 'blocked');
}

async function send(id, file) {
  const text = readFileSync(file, 'utf8').trimEnd();
  if (!text) throw new Error(`${file} is empty. Nothing was sent.`);
  const deadline = Date.now() + WAIT_SECONDS * 1000;
  while (!isReady(id)) {
    if (Date.now() > deadline) throw new Error(`${id} is waiting for the lead's answer in its own pane. Nothing was sent. Tell the lead, and send again after they answer.`);
    await new Promise(done => setTimeout(done, 1000));
  }
  rex(['send', '-b', id], text);
  rex(['send-key', '-b', id, 'enter']);
  process.stdout.write(`Sent to ${id}.\n`);
}

if (process.argv.length !== 4) {
  process.stderr.write('Usage: node scripts/rex-send.mjs <colleague id> <message file>\n');
  process.exitCode = 2;
} else {
  try {
    await send(process.argv[2], process.argv[3]);
  } catch (error) {
    process.stderr.write(`${error.stderr || error.message}\n`);
    process.exitCode = 1;
  }
}
