#!/usr/bin/env node
// Rehearses an organization without Orca: every ```text block in TRIALS.md goes to the leader, and each reply is passed to
// the agent it names. Bots can only read their own files here, so nothing leaves this computer except the model calls.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from './build.mjs';

const MAX_TURNS = 12;
const TURN_TIMEOUT_MS = 180_000;
const NOTE = '(Rehearsal: the handoff tool and outside systems are not available. Reply with exactly the one message you would send next, starting with "TO: <name>". It will be delivered for you.)';

export const parseTrials = text => [...text.matchAll(/^## (.+)\n[\s\S]*?^```text\n([\s\S]*?)^```/gm)].map(([, title, task]) => ({ title, task: task.trim() }));

/** The agent a reply is for, or undefined when it is for the lead, for someone unknown, or for nobody. */
export function recipient(data, reply) {
  const to = /^[*\s]*TO:[* ]*(.+)$/m.exec(reply)?.[1].toLowerCase() ?? '';
  return data.agents.find(({ id, name }) => [id, name.toLowerCase()].some(each => to.startsWith(each)))?.id;
}

function ask(cwd, message) {
  return new Promise((done, fail) => {
    const soul = `## SOUL.md\n\n${readFileSync(join(cwd, 'SOUL.md'), 'utf8')}`; // Orca puts SOUL.md in the bot's prompt the same way.
    const child = spawn('claude', ['-p', '--model', 'sonnet', '--tools', 'Read', '--allowedTools', 'Read', '--strict-mcp-config',
      '--append-system-prompt', soul, '--output-format', 'stream-json', '--verbose'], { cwd, timeout: TURN_TIMEOUT_MS });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { err += chunk; });
    child.on('error', error => fail(new Error(`Could not start claude: ${error.message}`)));
    child.on('close', code => {
      const events = out.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
      const result = events.find(({ type }) => type === 'result');
      if (code !== 0 || !result || result.is_error) return fail(new Error(`claude failed (exit ${code}): ${result?.result ?? err.slice(-400)}`));
      const files = events.filter(({ type }) => type === 'assistant').flatMap(({ message: { content } }) => content)
        .filter(({ type, name }) => type === 'tool_use' && name === 'Read').map(({ input }) => basename(input.file_path));
      done({ reply: result.result, files });
    });
    child.stdin.on('error', () => {}); // a child that dies early is reported by 'close'
    child.stdin.end(message);
  });
}

async function rehearse(data, out, { title, task }) {
  const thread = [`${data.lead.address} -> leader: ${task}`];
  const log = [`# ${title}`, `**${data.lead.address}**\n\n${task}`];
  let bot = data.agents.find(({ leader }) => leader).id;
  let turns = 0;
  while (bot && turns < MAX_TURNS) {
    turns += 1;
    const { reply, files } = await ask(join(out, 'orca', bot), `Thread so far:\n\n${thread.join('\n\n')}\n\n${NOTE}`);
    thread.push(`${bot} -> ${reply}`);
    log.push(`## ${turns}. ${bot}\n\n읽은 파일: ${files.join(', ') || '없음'}\n\n${reply}`);
    bot = recipient(data, reply);
  }
  if (bot) log.push(`**${MAX_TURNS}번 안에 끝나지 않아 멈췄습니다.**`);
  return { title, turns, ended: !bot, log: `${log.join('\n\n')}\n` };
}

async function main(orgDir) {
  const out = build(orgDir);
  const data = JSON.parse(readFileSync(join(orgDir, 'org.json'), 'utf8'));
  const trials = parseTrials(readFileSync(join(orgDir, 'TRIALS.md'), 'utf8'));
  if (!trials.length) throw new Error('TRIALS.md has no "## <title>" followed by a ```text block.');
  const dir = join(out, 'try');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const results = await Promise.allSettled(trials.map(trial => rehearse(data, out, trial)));
  results.forEach(({ value, reason }, i) => {
    if (reason) {
      process.exitCode = 1;
      process.stdout.write(`실패  ${trials[i].title}: ${reason.message}\n`);
      return;
    }
    const file = join(dir, `${i + 1}.md`);
    writeFileSync(file, value.log);
    process.stdout.write(`${value.ended ? '끝남' : '멈춤'}  ${value.title} (${value.turns}번): ${file}\n`);
  });
  process.stdout.write('끝까지 돌았다는 뜻일 뿐입니다. 대화를 읽고 TRIALS.md의 확인 항목을 직접 보세요.\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) {
    process.stderr.write('Usage: node scripts/try.mjs orgs/<name>\n');
    process.exitCode = 2;
  } else {
    main(resolve(process.argv[2])).catch(error => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    });
  }
}
