import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MATCH_SETTINGS, type MatchSettings } from '@bash-fighter/sim';
import { hudClockInfo } from '../src/flow/hud-status.ts';

const timed: MatchSettings = { ...DEFAULT_MATCH_SETTINGS, winCondition: 'timedKO', timeLimitTicks: 180 * 60, introFreezeTicks: 0 };

test('no settings yet (online, before the server sends them) leaves both HUD blocks off', () => {
  assert.deepEqual(hudClockInfo(null, 600), { timedBrawl: undefined, matchInfo: undefined });
});

test('Timed Brawl counts down what is left, in both the clock and the match-status block', () => {
  assert.deepEqual(hudClockInfo(timed, 60 * 60), {
    timedBrawl: { clockText: '2:00' },
    matchInfo: { winCondition: 'timedKO', clockText: '2:00' },
  });
});

test('every other mode shows time elapsed and no Timed Brawl clock', () => {
  const settings: MatchSettings = { ...DEFAULT_MATCH_SETTINGS, winCondition: 'stocks' };
  assert.deepEqual(hudClockInfo(settings, 65 * 60), {
    timedBrawl: undefined,
    matchInfo: { winCondition: 'stocks', clockText: '1:05' },
  });
});
