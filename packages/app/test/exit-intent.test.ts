import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowExitIntent } from '../src/exit-intent.ts';

const base = { clientY: 0, leftDocument: true, playingLive: true, matchAgeSec: 10, alreadyShown: false };

test('exit intent fires only when a live player moves the pointer out through the top edge', () => {
  assert.equal(shouldShowExitIntent(base), true);
  assert.equal(shouldShowExitIntent({ ...base, clientY: 300 }), false);
  assert.equal(shouldShowExitIntent({ ...base, leftDocument: false }), false);
  assert.equal(shouldShowExitIntent({ ...base, playingLive: false }), false);
  assert.equal(shouldShowExitIntent({ ...base, matchAgeSec: 1 }), false);
  assert.equal(shouldShowExitIntent({ ...base, alreadyShown: true }), false);
});

test('stayTitle names time left and rank in a first match only', async () => {
  const { stayTitle } = await import('../src/exit-intent.ts');
  const standing = { clockText: '0:23', rank: 1, total: 8 };
  assert.equal(stayTitle(1, standing), "0:23 left. You're 1st of 8.");
  assert.equal(stayTitle(2, standing), null);
  assert.equal(stayTitle(1, null), null);
});
