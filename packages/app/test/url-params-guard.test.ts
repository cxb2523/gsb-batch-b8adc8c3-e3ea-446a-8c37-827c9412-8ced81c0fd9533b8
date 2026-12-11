import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localMatchParams } from '../src/flow/url-params.ts';

// Issue #141: Number(null) and Number('') are both 0, so a missing or empty
// timeLimit/stocks param used to override the sim default with 0.
test('a missing or empty timeLimit leaves the sim default', () => {
  for (const q of ['?mode=timedKO', '?mode=timedKO&timeLimit=', '?mode=timedKO&timeLimit=-5']) {
    assert.deepEqual(localMatchParams(q, 1).settingsOverride, { winCondition: 'timedKO' }, q);
  }
});

test('a missing or empty stocks param leaves the sim default', () => {
  for (const q of ['?mode=stocks', '?mode=stocks&stocks=', '?mode=stocks&stocks=0']) {
    assert.deepEqual(localMatchParams(q, 1).settingsOverride, { winCondition: 'stocks' }, q);
  }
});

test('a real number still reaches the override', () => {
  assert.deepEqual(localMatchParams('?mode=timedKO&timeLimit=90', 1).settingsOverride,
    { winCondition: 'timedKO', timeLimitTicks: 5400 });
  assert.deepEqual(localMatchParams('?mode=stocks&stocks=3', 1).settingsOverride,
    { winCondition: 'stocks', startingStocks: 3 });
});
