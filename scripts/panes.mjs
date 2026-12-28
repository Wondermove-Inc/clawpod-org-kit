#!/usr/bin/env node
// Runs an organization in Herdr or Rex: one tab per organization, one Claude Code pane per bot, the leader on the left.
//   node scripts/panes.mjs open orgs/<name>          opens the tab; run it from a Herdr or Rex pane
//   node scripts/panes.mjs send <colleague id> <file>  how the bots message each other
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { SEND, build, claudeModel } from './build.mjs';

const WAIT_SECONDS = 90;
// The lead's own CLAUDE.md is about the lead's work. A bot that follows it leaves its role.
const SETTINGS = JSON.stringify({ claudeMdExcludes: [join(homedir(), '.claude', '**')] });

function run(command, args, input = '') {
  try {
    return execFileSync(command, args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    throw new Error(`${command} ${args.slice(0, 2).join(' ')}: ${error.stderr || error.message}`);
  }
}

const herdr = (...args) => {
  const out = run('herdr', args);
  return out.trim() ? JSON.parse(out).result : undefined;
};

const inHerdr = {
  names: () => herdr('agent', 'list').agents.map(({ name }) => name),
  tab(label, { home }) {
    return herdr('tab', 'create', '--workspace', process.env.HERDR_WORKSPACE_ID, '--label', label, '--cwd', home, '--no-focus').root_pane.pane_id;
  },
  // Herdr's ratio is the share the old pane keeps.
  split: (pane, direction, share, { home }) => herdr('pane', 'split', pane, '--direction', direction, '--ratio', String(1 - share), '--cwd', home, '--no-focus').pane.pane_id,
  start(pane, { id, args }, retry = true) {
    herdr('pane', 'rename', pane, id);
    try {
      herdr('agent', 'start', id, '--kind', 'claude', '--pane', pane, '--timeout', '15000', '--', ...args);
    } catch (error) {
      if (error.message.includes('agent_not_ready')) return; // the bot is up and asks the lead something in its pane
      // A shell that asks something as it opens (oh-my-zsh offers updates) swallows the first command; the second one arrives.
      if (!retry || !error.message.includes('"timeout"')) throw error;
      if (!inHerdr.names().includes(id)) inHerdr.start(pane, { id, args }, false);
    }
  },
  /** False when the colleague is asking its lead something. */
  send(id, text) {
    try {
      herdr('agent', 'prompt', id, text);
      return true;
    } catch (error) {
      if (error.message.includes('agent_blocked')) return false;
      throw error;
    }
  },
};

const rex = (...args) => run('rex', args);
const rexStart = ({ id, home, args }) => ['--label', id, '--cwd', home, '--keep-open', '--focus=false', '--json', '--', 'claude', ...args];

// Rex starts the program together with its pane, so there is nothing left for start().
const inRex = {
  names: () => JSON.parse(rex('ls', '--json')).sessions.flatMap(({ session_id: session }) => JSON.parse(rex('block', 'ls', '-s', session, '--json')).blocks.map(({ label }) => label)),
  tab(label, bot) {
    const { session_id: session } = JSON.parse(rex('block', 'inspect', process.env.REX_BLOCK, '--json'));
    const { window_id: tab, block_ids: [pane] } = JSON.parse(rex('run', '-s', session, ...rexStart(bot)));
    rex('window', 'rename', tab, label, '-s', session);
    return pane;
  },
  split: (pane, direction, share, bot) => JSON.parse(rex('split', '-b', pane, `--split=${direction === 'down' ? 'below' : direction}`, '--ratio', String(Math.round(share * 100)), ...rexStart(bot))).block_ids[0],
  start() {},
  send(id, text) {
    // The Enter that sends a message would answer "Yes" to a permission question.
    const { records } = JSON.parse(rex('block', 'call', '-b', id, 'program_status'));
    if (!records?.length || records.some(({ state }) => state === 'blocked')) return false;
    run('rex', ['send', '-b', id], text);
    rex('send-key', '-b', id, 'enter');
    return true;
  },
};

function here() {
  if (process.env.HERDR_ENV === '1') return inHerdr;
  if (process.env.REX_BLOCK) return inRex;
  throw new Error('This is not a Herdr or Rex pane. Open one and run this there.');
}

const readOrg = dir => JSON.parse(readFileSync(join(dir, 'org.json'), 'utf8'));

function open(orgDir) {
  const mux = here();
  const out = build(orgDir);
  const { organization, agents } = readOrg(orgDir);
  const bots = agents.toSorted((a, b) => Boolean(b.leader) - Boolean(a.leader)).map(agent => ({
    id: agent.id,
    home: join(orgDir, 'panes', agent.id), // outside out/, because the next build deletes out/ under the bots
    // Bots may write in their own folder and message each other; Claude Code asks in the pane before anything else.
    args: ['--model', claudeModel(agent), '--permission-mode', 'acceptEdits', '--allowedTools', `Bash(${SEND}:*)`, '--settings', SETTINGS],
  }));
  const names = mux.names();
  const taken = bots.filter(({ id }) => names.includes(id)).map(({ id }) => id);
  if (taken.length) throw new Error(`Already open: ${taken.join(', ')}. Close that tab, or pick other ids, and run this again. Nothing was changed.`);
  for (const { id, home } of bots) cpSync(join(out, 'panes', id), home, { recursive: true });

  const [leader, ...workers] = bots;
  const label = organization.name;
  const panes = [mux.tab(label, leader)];
  workers.forEach((bot, i) => panes.push(mux.split(panes.at(-1), i ? 'down' : 'right', i ? (workers.length - i) / (workers.length - i + 1) : 0.5, bot)));
  bots.forEach((bot, i) => mux.start(panes[i], bot));
  process.stdout.write(`열림  ${label}: ${bots.map(({ id }) => id).join(', ')}\n`);
}

async function send(id, file) {
  const mux = here();
  const from = basename(process.cwd());
  const colleagues = readOrg(resolve('../..')).agents.map(agent => agent.id).filter(each => each !== from);
  if (!colleagues.includes(id)) throw new Error(`${id} is not a colleague. Use one of: ${colleagues.join(', ')}. Nothing was sent.`);
  const text = readFileSync(file, 'utf8').trim();
  if (!text) throw new Error(`${file} is empty. Nothing was sent.`);
  const deadline = Date.now() + WAIT_SECONDS * 1000;
  while (!mux.send(id, `From ${from}:\n${text}`)) {
    if (Date.now() > deadline) throw new Error(`${id} is waiting for the lead's answer in its own pane. Nothing was sent. Tell the lead, and send again after they answer.`);
    await new Promise(done => setTimeout(done, 1000));
  }
  process.stdout.write(`Sent to ${id}.\n`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'open' && args.length === 1) open(resolve(args[0]));
  else if (command === 'send' && args.length === 2) await send(...args);
  else throw new Error('Usage: node scripts/panes.mjs open orgs/<name> | send <colleague id> <file>');
} catch (error) {
  process.stderr.write(`${error.message.trim()}\n`);
  process.exitCode = 1;
}
