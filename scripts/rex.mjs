#!/usr/bin/env node
// Opens an organization in Rex: one session, one Claude Code pane per bot, the leader on the left.
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { REX_SEND, build, claudeModel } from './build.mjs';

function rex(...args) {
  try {
    return execFileSync('rex', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('rex is not on PATH. Install it with: brew install --cask rex-app');
    throw new Error(`rex ${args.slice(0, 2).join(' ')}: ${error.stderr}`);
  }
}

function open(orgDir) {
  const name = basename(orgDir);
  const out = build(orgDir);
  const { agents } = JSON.parse(readFileSync(join(orgDir, 'org.json'), 'utf8'));
  const bots = agents.toSorted((a, b) => Boolean(b.leader) - Boolean(a.leader)).map(agent => ({ id: agent.id, model: claudeModel(agent) }));
  // Rex allows two sessions with one name, and then the name no longer finds either.
  if (JSON.parse(rex('ls', '--json')).sessions?.some(({ label }) => label === name)) throw new Error(`A Rex session named ${name} is already open. Close it with "rex kill ${name}" and run this again. Nothing was changed.`);

  // The bots live outside out/, because the next build deletes out/ under them.
  const start = ({ id, model }) => {
    const home = join(orgDir, 'rex', id);
    cpSync(join(out, 'rex', id), home, { recursive: true });
    // Bots may write in their own folder and message each other; Claude Code asks in the pane before anything else.
    return ['--cwd', home, '--keep-open', '--json', '--', 'claude', '--model', model, '--permission-mode', 'acceptEdits', '--allowedTools', `Bash(${REX_SEND}:*)`];
  };
  const [leader, ...workers] = bots;
  const { session_id: session, initial_windows: [{ block_ids: [first] }] } = JSON.parse(rex('new', name, '--window', name, ...start(leader)));
  rex('block', 'rename', '-s', session, first, leader.id);
  let anchor = first;
  workers.forEach((bot, i) => {
    const place = i === 0 ? ['--split=right'] : ['--split=below', '--ratio', String(Math.round(100 * (workers.length - i) / (workers.length - i + 1)))];
    [anchor] = JSON.parse(rex('split', '-s', session, '-b', anchor, ...place, '--label', bot.id, '--focus=false', ...start(bot))).block_ids;
  });
  process.stdout.write(`열림  ${name}: ${bots.map(({ id }) => id).join(', ')}\n`);
}

if (process.argv.length !== 3) {
  process.stderr.write('Usage: node scripts/rex.mjs orgs/<name>\n');
  process.exitCode = 2;
} else {
  try {
    open(resolve(process.argv[2]));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
