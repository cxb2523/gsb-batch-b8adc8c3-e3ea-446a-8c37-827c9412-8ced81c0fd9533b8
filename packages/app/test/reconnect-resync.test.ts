import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resyncLocalTickAfterSnapshot } from '../src/reconnect-resync.ts';

test('a snapshot ahead of the local tick advances it to the snapshot tick', () => {
  assert.equal(resyncLocalTickAfterSnapshot(0, 5400), 5400);
});

test('a snapshot behind or equal to the local tick preserves the local tick', () => {
  assert.equal(resyncLocalTickAfterSnapshot(5400, 0), 5400);
  assert.equal(resyncLocalTickAfterSnapshot(5400, 5400), 5400);
});
