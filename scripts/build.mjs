#!/usr/bin/env node
// Builds one organization folder (org.json + prose/<agent id>.md) into out/clawpod, out/orca, out/herdr, out/rex and out/view.html.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkOrgData, directRoomId, embedView, renderFiles, roomPlaceholder, roomsOf, verifyFiles } from './org-data.mjs';

const CLAWPOD_NAMES = { soulMd: 'SOUL.md', agentsMd: 'AGENTS.md', toolsMd: 'TOOLS.md', organizationsMd: 'ORGANIZATIONS.md', workflowMd: 'WORKFLOW.md' };
// Orca and Herdr rewrite a bot's AGENTS.md, so the team habits need another name there.
const BOT_NAMES = { ...CLAWPOD_NAMES, agentsMd: 'TEAM.md' };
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

// Without group rooms a colleague knows nothing but the message.
const ALONE = 'A colleague sees only what you send them. Put everything they need in each message: the full original request, the full current result and any verdict on it. After you hand work over, end your turn. Send nothing that only confirms receipt.';

/** ClawPod room ids mean nothing elsewhere, so they become `direct` and `group`, and SOUL.md opens with how this place works. */
function adapt(data, agentId, files, { direct, group, intro }) {
  let organizationsMd = files.organizationsMd.replace(roomPlaceholder(directRoomId(agentId)), direct);
  for (const room of roomsOf(data, agentId)) organizationsMd = organizationsMd.replace(roomPlaceholder(room.id), group);
  const summary = data.agents.find(({ id }) => id === agentId).summary.en;
  return { ...files, organizationsMd, soulMd: [summary, '## Read first', ...intro, files.soulMd].join('\n\n') };
}

/** Orca puts only SOUL.md in a bot's prompt, so SOUL.md sends the bot to the other files. */
const toOrca = (data, agentId, files) => adapt(data, agentId, files, {
  direct: 'your own Orca chat',
  group: 'the Orca bot group with this name',
  intro: [
    'At the start of every task, read these files in this folder in full. They are part of your instructions.',
    FILES_TO_READ,
    'A "1:1 room" in these files is your own Orca chat. A group room is the Orca bot group with the same name: pass work on with the group\'s handoff action and ask a colleague with its question action. When the lead gave you the task in a group room, report and ask the lead in that room: Orca does not let you send from a group to your own 1:1 chat.',
  ],
});

/** Herdr has no group rooms: a bot sees only the messages sent to it. */
const toHerdr = (data, agentId, files) => adapt(data, agentId, files, {
  direct: 'your own Herdr chat',
  group: 'none in Herdr; send to each member with hb',
  intro: [
    'These files in this folder are part of your instructions. At the start of every task, read any of them that is not already in your context.',
    FILES_TO_READ,
    `A "1:1 room" in these files is your own Herdr chat: answer there as usual. There are no group rooms. Send a colleague work or a question with \`hb send --from ${agentId} --to <colleague id> --type handoff --body-file <file>\` (or \`--type question\`).`,
    ALONE,
  ],
});

// Bots run in orgs/<name>/rex/<id>, so this path is the same for all of them.
export const REX_SEND = 'node ../../../../scripts/rex-send.mjs';

/** Rex is only a terminal: each bot is a Claude Code pane whose label is the bot's id. */
const toRex = (data, agentId, files) => adapt(data, agentId, files, {
  direct: 'your own Rex pane',
  group: 'none in Rex; send to each member',
  intro: [
    'These files in this folder are part of your instructions. At the start of every task, read any of them that is not already in your context.',
    FILES_TO_READ,
    `A "1:1 room" in these files is your own Rex pane: answer there as usual. There are no group rooms. To send a colleague work or a question, write the message to a file in this folder, then run exactly \`${REX_SEND} <colleague id> <file>\`. If it says the colleague is waiting for the lead, tell the lead. Start every such message with \`From ${agentId}:\`. A message without a \`From\` line is from the lead.`,
    ALONE,
  ],
});

/** Herdr and Rex start bots in Claude Code, which takes the model name without its provider. */
export function claudeModel({ id, model: { main } }) {
  if (!main.startsWith('anthropic/claude-')) throw new Error(`${id}: bots run on Claude Code here, so model.main must be anthropic/claude-*, not ${main}.`);
  return main.slice('anthropic/'.length);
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
    return { id, clawpod: files, orca: toOrca(data, id, files), herdr: toHerdr(data, id, files), rex: toRex(data, id, files) };
  });
  const out = join(orgDir, 'out');
  rmSync(out, { recursive: true, force: true });
  for (const { id, ...targets } of outputs) {
    for (const [target, names] of [['clawpod', CLAWPOD_NAMES], ['orca', BOT_NAMES], ['herdr', BOT_NAMES], ['rex', BOT_NAMES]]) {
      const dir = join(out, target, id);
      mkdirSync(dir, { recursive: true });
      for (const [key, name] of Object.entries(names)) writeFileSync(join(dir, name), `${targets[target][key].trimEnd()}\n`);
    }
  }
  // Claude Code loads CLAUDE.local.md by itself and hb never writes it, so these bots start with all five files.
  for (const target of ['herdr', 'rex']) for (const { id } of outputs) writeFileSync(join(out, target, id, 'CLAUDE.local.md'), Object.values(BOT_NAMES).map(name => `@${name}\n`).join(''));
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
