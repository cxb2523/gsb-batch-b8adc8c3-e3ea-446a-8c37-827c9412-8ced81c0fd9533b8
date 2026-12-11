import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MatchSession } from '../src/flow/match-session.ts';
import type { Match } from '../src/match.ts';
import type { NetMatch } from '../src/net-match.ts';

test('switching from an online match clears it so the local match is recognized as running', () => {
  const session = new MatchSession();
  let stopCalls = 0;
  let destroyCalls = 0;
  session.netMatch = {
    stop: () => { stopCalls++; },
    renderer: { destroy: () => { destroyCalls++; } },
  } as unknown as NetMatch;
  session.match = {} as Match;

  assert.equal(session.isLocalMatchRunning(), false);
  session.stopNetMatch();

  assert.equal(stopCalls, 1);
  assert.equal(destroyCalls, 1);
  assert.equal(session.netMatch, null);
  assert.equal(session.isLocalMatchRunning(), true);
});

test('local and online match flows both stop the previous NetMatch through MatchSession', () => {
  const localFlow = readFileSync(new URL('../src/flow/local-match.ts', import.meta.url), 'utf8');
  const onlineFlow = readFileSync(new URL('../src/flow/online-match.ts', import.meta.url), 'utf8');

  assert.match(localFlow, /session\.stopNetMatch\(\);/);
  assert.match(onlineFlow, /session\.stopNetMatch\(\);/);
});
