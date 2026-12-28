import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseTrials, recipient } from './try.mjs';

const sample = name => readFileSync(new URL(`../orgs/notice-team/${name}`, import.meta.url), 'utf8');

test('the sample has its three trials', () => {
  const trials = parseTrials(sample('TRIALS.md'));
  assert.equal(trials.length, 3);
  for (const { task } of trials) assert.ok(task && !task.includes('```'));
});

test('a reply goes to the agent it names, and anything else ends the rehearsal', () => {
  const data = JSON.parse(sample('org.json'));
  assert.equal(recipient(data, 'TO: Leo\n\nhi'), 'leo');
  assert.equal(recipient(data, '**TO: Ivy (ivy)**\nhi'), 'ivy');
  assert.equal(recipient(data, 'TO: 준혁님\nLeo가 썼습니다'), undefined);
  assert.equal(recipient(data, 'no address, mentions Leo'), undefined);
});
