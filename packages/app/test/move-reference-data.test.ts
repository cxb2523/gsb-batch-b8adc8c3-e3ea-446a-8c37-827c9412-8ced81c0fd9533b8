import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANCHOR_CHARACTER,
  BALLAST_CHARACTER,
  PLACEHOLDER_CHARACTER,
  REED_CHARACTER,
  SCRAPPER_CHARACTER,
  VOLTLING_CHARACTER,
  WISP_CHARACTER,
  ZEPHYR_CHARACTER,
} from '@bash-fighter/content';
import { moveReferenceFor } from '../src/move-reference-data.ts';

const ROSTER = [
  PLACEHOLDER_CHARACTER,
  BALLAST_CHARACTER,
  VOLTLING_CHARACTER,
  REED_CHARACTER,
  WISP_CHARACTER,
  ZEPHYR_CHARACTER,
  ANCHOR_CHARACTER,
  SCRAPPER_CHARACTER,
];

test('moveReferenceFor returns one entry per move in the same order for every character', () => {
  for (const character of ROSTER) {
    const entries = moveReferenceFor(character);
    assert.equal(
      entries.length,
      character.moves.length,
      `${character.name}: expected ${character.moves.length} entries, got ${entries.length}`,
    );
    assert.deepEqual(
      entries.map((e) => e.id),
      character.moves.map((m) => m.id),
      `${character.name}: entry ids must match character.moves order`,
    );
  }
});

test('every move reference entry has valid name, description, stats, and input text', () => {
  for (const character of ROSTER) {
    const entries = moveReferenceFor(character);
    for (const entry of entries) {
      assert.ok(
        entry.name.trim().length > 0,
        `${character.name} move ${entry.id}: expected non-empty name`,
      );
      assert.ok(
        entry.description.trim().length > 0 && entry.description.endsWith('.'),
        `${character.name} (${entry.name}): expected non-empty description ending in '.'`,
      );
      assert.ok(
        Number.isFinite(entry.damage) && entry.damage >= 0,
        `${character.name} (${entry.name}): expected finite damage >= 0, got ${entry.damage}`,
      );
      assert.ok(
        Number.isFinite(entry.startup) && entry.startup >= 0,
        `${character.name} (${entry.name}): expected finite startup >= 0, got ${entry.startup}`,
      );
      assert.ok(
        Number.isFinite(entry.totalFrames) && entry.totalFrames > 0,
        `${character.name} (${entry.name}): expected finite totalFrames > 0, got ${entry.totalFrames}`,
      );
      assert.ok(
        entry.input.trim().length > 0 && entry.input.includes('(touch:'),
        `${character.name} (${entry.name}): expected non-empty keyboard/touch input text`,
      );
    }
  }
});
