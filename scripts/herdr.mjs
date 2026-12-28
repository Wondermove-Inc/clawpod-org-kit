#!/usr/bin/env node
// Creates or updates an organization's bots in Herdr through hb, then starts them.
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build, claudeModel } from './build.mjs';
import { BUILD_MARKER } from './org-data.mjs';

function hb(...args) {
  let out;
  try {
    out = execFileSync('hb', ['--json', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('hb is not on PATH.');
    out = error.stdout;
  }
  const answer = JSON.parse(out);
  if (!answer.ok) throw new Error(`hb ${args.slice(0, 3).join(' ')}: ${answer.error}`);
  return answer.data;
}

function install(orgDir) {
  const out = build(orgDir);
  const data = JSON.parse(readFileSync(join(orgDir, 'org.json'), 'utf8'));
  const existing = new Map(hb('bot', 'list').map(bot => [bot.name, bot]));
  // Every bot is checked before the first one is touched, so a clash or a busy bot changes nothing.
  const bots = data.agents.map(agent => ({ id: agent.id, model: claudeModel(agent), exists: existing.has(agent.id) }));
  for (const { id } of bots.filter(({ exists }) => exists)) {
    if (!hb('bot', 'show', id).soul?.includes(BUILD_MARKER(data.organization.name))) throw new Error(`A bot named ${id} already exists and is not from this organization. Pick another id. Nothing was changed.`);
    if (Object.values(existing.get(id).chats).some(({ status }) => status === 'working')) throw new Error(`${id} is working. Run this again when it has finished. Nothing was changed.`);
  }
  for (const { id, model, exists } of bots) {
    const files = join(out, 'herdr', id);
    const { home } = hb('bot', 'create', id, '--agent', 'claude', '--model', model, '--delivery', 'push', '--soul', join(files, 'SOUL.md'));
    cpSync(files, home, { recursive: true });
    hb('bot', exists ? 'restart' : 'up', id);
    process.stdout.write(`${exists ? '고침' : '만듦'}  ${id}: ${home}\n`);
  }
}

if (process.argv.length !== 3) {
  process.stderr.write('Usage: node scripts/herdr.mjs orgs/<name>\n');
  process.exitCode = 2;
} else {
  try {
    install(resolve(process.argv[2]));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
