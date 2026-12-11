import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devMinFighterPx, isQaSession, localMatchParams, serverUrl } from '../src/flow/url-params.ts';

test('only ?qa=1 marks a QA session', () => {
  assert.equal(isQaSession('?qa=1'), true);
  assert.equal(isQaSession('?qa=true'), false);
  assert.equal(isQaSession(''), false);
});

test('the match server is same-origin by default and ?server= overrides it', () => {
  assert.equal(serverUrl({ search: '', protocol: 'https:', host: 'bashfighter.com' }), 'wss://bashfighter.com/socket');
  assert.equal(serverUrl({ search: '', protocol: 'http:', host: 'localhost:5173' }), 'ws://localhost:5173/socket');
  assert.equal(
    serverUrl({ search: '?server=ws://127.0.0.1:8080', protocol: 'https:', host: 'bashfighter.com' }),
    'ws://127.0.0.1:8080',
  );
});

test('?minFighterPx= only accepts a positive number', () => {
  assert.equal(devMinFighterPx(''), null);
  assert.equal(devMinFighterPx('?minFighterPx=48'), 48);
  assert.equal(devMinFighterPx('?minFighterPx=0'), null);
  assert.equal(devMinFighterPx('?minFighterPx=big'), null);
});

test('a plain local match is seeded from the clock with no overrides', () => {
  assert.deepEqual(localMatchParams('', 1234), { crowd20: false, seed: 1234, arenaOverride: null, settingsOverride: undefined });
});

test('?seed= pins the seed to 32 bits and a non-numeric one falls back to the clock', () => {
  assert.equal(localMatchParams('?seed=1003', 1234).seed, 1003);
  assert.equal(localMatchParams('?seed=4294967297', 1234).seed, 1);
  assert.equal(localMatchParams('?seed=abc', 1234).seed, 1234);
});

test('?arena= is honoured only for a known stage id', () => {
  assert.equal(localMatchParams('?arena=battle-royale-20', 0).arenaOverride, 'battle-royale-20');
  assert.equal(localMatchParams('?arena=nowhere', 0).arenaOverride, null);
});

test('?mode= switches the local harness to Timed Brawl or Stocks', () => {
  const params = localMatchParams('?crowd20=1&mode=timedKO&timeLimit=2.5', 0);
  assert.equal(params.crowd20, true);
  assert.deepEqual(params.settingsOverride, { winCondition: 'timedKO', timeLimitTicks: 150 });
  assert.deepEqual(localMatchParams('?mode=stocks&stocks=3', 0).settingsOverride, { winCondition: 'stocks', startingStocks: 3 });
  assert.equal(localMatchParams('?mode=bogus', 0).settingsOverride, undefined);
});

test('?mode= params that round to 0 fall back to the sim default (#152)', () => {
  assert.deepEqual(
    localMatchParams('?mode=timedKO&timeLimit=0.001', 0).settingsOverride,
    { winCondition: 'timedKO' },
  );
  assert.deepEqual(
    localMatchParams('?mode=stocks&stocks=0.4', 0).settingsOverride,
    { winCondition: 'stocks' },
  );
  // A value that rounds to something positive still overrides.
  assert.deepEqual(
    localMatchParams('?mode=stocks&stocks=1.4', 0).settingsOverride,
    { winCondition: 'stocks', startingStocks: 1 },
  );
});
