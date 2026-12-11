import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Sim } from '@bash-fighter/sim/src/index.ts';
import { newSeatTrace, observeTick, sampleSecond, TRACE_MAX_ENTRIES } from '../src/session-trace.ts';

const FIXED_ONE = 65536;

interface FakeFighter {
  posX: number;
  posY: number;
  percent: number;
  eliminated: boolean;
}

function fakeSim(fighters: FakeFighter[]): Sim {
  return { getFighter: (slot: number) => fighters[slot]! } as unknown as Sim;
}

test('observeTick counts only increasing damage and accumulates landed hits', () => {
  const trace = newSeatTrace();

  observeTick(trace, 0, 0);
  observeTick(trace, 10, 2);
  observeTick(trace, 10, 3);
  observeTick(trace, 5, 3);

  assert.equal(trace.hitsTaken, 1);
  assert.equal(trace.hitsDealt, 3);
});

test('sampleSecond records rounded fighter values and nearby alive enemies', () => {
  const trace = newSeatTrace();
  trace.hitsTaken = 2;
  trace.hitsDealt = 3;
  trace.hadInput = true;
  const sim = fakeSim([
    { posX: 10.6 * FIXED_ONE, posY: -2.4 * FIXED_ONE, percent: 15.6 * FIXED_ONE, eliminated: false },
    { posX: 110.6 * FIXED_ONE, posY: -2.4 * FIXED_ONE, percent: 0, eliminated: false },
    { posX: 310.6 * FIXED_ONE, posY: -2.4 * FIXED_ONE, percent: 0, eliminated: false },
    { posX: 410.6 * FIXED_ONE, posY: -2.4 * FIXED_ONE, percent: 0, eliminated: false },
    { posX: 11.6 * FIXED_ONE, posY: -2.4 * FIXED_ONE, percent: 0, eliminated: false },
  ]);

  sampleSecond(trace, sim, 0, [0, 1, 2, 3], 12);

  assert.deepEqual(trace.entries, [[12, 11, -2, 16, 100, 2, 2, 3, 1, 1]]);
});

test('sampleSecond uses no-enemy values and marks an eliminated fighter dead', () => {
  const trace = newSeatTrace();
  const sim = fakeSim([
    { posX: 0, posY: 0, percent: 0, eliminated: true },
  ]);

  sampleSecond(trace, sim, 0, [0], 1);

  assert.deepEqual(trace.entries[0], [1, 0, 0, 0, -1, 0, 0, 0, 0, 0]);
});

test('sampleSecond resets per-second counters before the next sample', () => {
  const trace = newSeatTrace();
  trace.hitsTaken = 1;
  trace.hitsDealt = 2;
  trace.hadInput = true;
  const sim = fakeSim([
    { posX: 0, posY: 0, percent: 0, eliminated: false },
  ]);

  sampleSecond(trace, sim, 0, [0], 1);
  assert.equal(trace.hitsTaken, 0);
  assert.equal(trace.hitsDealt, 0);
  assert.equal(trace.hadInput, false);

  sampleSecond(trace, sim, 0, [0], 2);
  assert.deepEqual(trace.entries[1], [2, 0, 0, 0, -1, 0, 0, 0, 0, 1]);
});

test('sampleSecond stops appending at TRACE_MAX_ENTRIES', () => {
  const trace = newSeatTrace();
  const sim = fakeSim([
    { posX: 0, posY: 0, percent: 0, eliminated: false },
  ]);

  for (let second = 1; second <= TRACE_MAX_ENTRIES + 2; second++) {
    sampleSecond(trace, sim, 0, [0], second);
  }

  assert.equal(TRACE_MAX_ENTRIES, 90);
  assert.equal(trace.entries.length, 90);
  assert.equal(trace.entries.at(-1)?.[0], TRACE_MAX_ENTRIES);
});
