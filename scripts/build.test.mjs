import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { build } from './build.mjs';

const SAMPLE = fileURLToPath(new URL('../orgs/notice-team', import.meta.url));
const IDS = ['nora', 'leo', 'ivy'];
const withCopy = run => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-org-kit-'));
  try {
    cpSync(SAMPLE, dir, { recursive: true });
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const read = (...parts) => readFileSync(join(...parts), 'utf8');

test('every target carries the same roles, rules and workflow', () => withCopy(dir => {
  const out = build(dir);
  for (const id of IDS) {
    const clawpod = join(out, 'clawpod', id);
    assert.deepEqual(readdirSync(clawpod).sort(), ['AGENTS.md', 'ORGANIZATIONS.md', 'SOUL.md', 'TOOLS.md', 'WORKFLOW.md']);
    for (const [target, extra] of [['orca', []], ['herdr', ['CLAUDE.local.md']], ['rex', ['CLAUDE.local.md']]]) {
      const bot = join(out, target, id);
      assert.deepEqual(readdirSync(bot).sort(), [...extra, 'ORGANIZATIONS.md', 'SOUL.md', 'TEAM.md', 'TOOLS.md', 'WORKFLOW.md']);
      assert.equal(read(bot, 'WORKFLOW.md'), read(clawpod, 'WORKFLOW.md'));
      assert.equal(read(bot, 'TOOLS.md'), read(clawpod, 'TOOLS.md'));
      assert.equal(read(bot, 'TEAM.md'), read(clawpod, 'AGENTS.md'));
      assert.ok(read(bot, 'SOUL.md').endsWith(read(clawpod, 'SOUL.md')));
      const beforeRooms = text => text.split('## Rooms')[0];
      assert.equal(beforeRooms(read(bot, 'ORGANIZATIONS.md')), beforeRooms(read(clawpod, 'ORGANIZATIONS.md')));
      for (const name of readdirSync(bot)) assert.doesNotMatch(read(bot, name), /ROOM_ID:|<!-- WRITE/);
    }
  }
}));

test('a missing, unknown or repeated slot stops the build and keeps the last output', () => withCopy(dir => {
  const out = build(dir);
  const prose = join(dir, 'prose', 'leo.md');
  const good = read(prose);
  for (const [bad, message] of [
    [good.replace('## soul.goals', '## soul.gaols'), /Slots without text: soul\.goals/],
    [`${good}\n## soul.extra\n\ntext\n`, /Unknown slots: soul\.extra/],
    [`${good}\n## soul.goals\n\ntext\n`, /written twice/],
  ]) {
    writeFileSync(prose, bad);
    assert.throws(() => build(dir), message);
    assert.match(read(out, 'clawpod', 'leo', 'SOUL.md'), /Leo/);
  }
}));

test('bad org data stops the build', () => withCopy(dir => {
  const file = join(dir, 'org.json');
  const data = JSON.parse(read(file));
  data.agents[1].leader = true;
  writeFileSync(file, JSON.stringify(data));
  assert.throws(() => build(dir), /org\.json/);
}));
