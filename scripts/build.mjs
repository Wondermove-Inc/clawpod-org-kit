#!/usr/bin/env node
// Builds one organization folder (org.json + prose/<agent id>.md) into out/clawpod, out/orca and out/view.html.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkOrgData, directRoomId, embedView, renderFiles, roomPlaceholder, roomsOf, verifyFiles } from './org-data.mjs';

const CLAWPOD_NAMES = { soulMd: 'SOUL.md', agentsMd: 'AGENTS.md', toolsMd: 'TOOLS.md', organizationsMd: 'ORGANIZATIONS.md', workflowMd: 'WORKFLOW.md' };
// Orca rewrites a bot's AGENTS.md, so the team habits need another name there.
const ORCA_NAMES = { ...CLAWPOD_NAMES, agentsMd: 'TEAM.md' };
const VIEW_TEMPLATE = new URL('../assets/org-view.html', import.meta.url);

/** `## <slot name>` starts each slot; everything up to the next one is its text. */
export function parseProse(text) {
  const [before, ...parts] = text.split(/^## (.+)$/m);
  if (before.trim()) throw new Error('Prose must start with a "## <slot name>" line.');
  const slots = new Map();
  for (let i = 0; i < parts.length; i += 2) {
    const name = parts[i].trim();
    if (slots.has(name)) throw new Error(`Slot "${name}" is written twice.`);
    slots.set(name, parts[i + 1].trim());
  }
  return slots;
}

export function fillSlots(files, slots) {
  const unused = new Set(slots.keys());
  const missing = [];
  const filled = Object.fromEntries(Object.entries(files).map(([key, text]) => [key, text.replace(/<!-- WRITE: (\S+) -->/g, (whole, name) => {
    unused.delete(name);
    if (!slots.get(name)) missing.push(name);
    return slots.get(name) ?? whole;
  })]));
  if (missing.length) throw new Error(`Slots without text: ${missing.join(', ')}`);
  if (unused.size) throw new Error(`Unknown slots: ${[...unused].join(', ')}`);
  return filled;
}

const FILES_TO_READ = '1. ORGANIZATIONS.md: the team, who decides what, and where to report\n2. WORKFLOW.md: how the work runs and when to stop and ask\n3. TEAM.md: this team\'s habits\n4. TOOLS.md: the systems the team uses';

/** ClawPod room ids mean nothing in Orca, and Orca puts only SOUL.md in a bot's prompt, so SOUL.md sends the bot to the other files. */
function toOrca(data, agentId, files) {
  let organizationsMd = files.organizationsMd.replace(roomPlaceholder(directRoomId(agentId)), 'your own Orca chat');
  for (const room of roomsOf(data, agentId)) organizationsMd = organizationsMd.replace(roomPlaceholder(room.id), 'the Orca bot group with this name');
  const soulMd = [
    data.agents.find(({ id }) => id === agentId).summary.en,
    '## Read first',
    'At the start of every task, read these files in this folder in full. They are part of your instructions.',
    FILES_TO_READ,
    'A "1:1 room" in these files is your own Orca chat. A group room is the Orca bot group with the same name: pass work on with the group\'s handoff action and ask a colleague with its question action. When the lead gave you the task in a group room, report and ask the lead in that room: Orca does not let you send from a group to your own 1:1 chat.',
    files.soulMd,
  ].join('\n\n');
  return { ...files, organizationsMd, soulMd };
}

const failOn = (problems, where) => {
  if (problems.length) throw new Error(problems.map(p => `${where}: ${p.at ?? p.file}: ${p.message}`).join('\n'));
};

export function build(orgDir) {
  const data = JSON.parse(readFileSync(join(orgDir, 'org.json'), 'utf8'));
  failOn(checkOrgData(data), 'org.json');
  // Every agent is checked before anything is written, so a failed build leaves the last good output alone.
  const outputs = data.agents.map(({ id }) => {
    const proseFile = join(orgDir, 'prose', `${id}.md`);
    let files;
    try {
      files = fillSlots(renderFiles(data, id), parseProse(readFileSync(proseFile, 'utf8')));
    } catch (error) {
      throw new Error(`${proseFile}: ${error.message}`);
    }
    failOn(verifyFiles(data, id, files, 'drafted'), proseFile);
    return { id, clawpod: files, orca: toOrca(data, id, files) };
  });
  const out = join(orgDir, 'out');
  rmSync(out, { recursive: true, force: true });
  for (const { id, ...targets } of outputs) {
    for (const [target, names] of [['clawpod', CLAWPOD_NAMES], ['orca', ORCA_NAMES]]) {
      const dir = join(out, target, id);
      mkdirSync(dir, { recursive: true });
      for (const [key, name] of Object.entries(names)) writeFileSync(join(dir, name), `${targets[target][key].trimEnd()}\n`);
    }
  }
  writeFileSync(join(out, 'view.html'), embedView(readFileSync(VIEW_TEMPLATE, 'utf8'), data));
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) {
    process.stderr.write('Usage: node scripts/build.mjs orgs/<name>\n');
    process.exitCode = 2;
  } else {
    try {
      process.stdout.write(`${build(resolve(process.argv[2]))}\n`);
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
