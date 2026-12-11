import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MoveId } from '../../sim/src/moves/types.ts';
import * as fx from '../../sim/src/math/fixed.ts';
import { ALL_CHARACTERS, LANCER_IN_ROSTER } from '../src/characters.ts';
import { LANCER_CHARACTER } from '../src/characters/lancer/data.ts';
import { REED_CHARACTER } from '../src/characters/reed/data.ts';
import { assertValidCharacter, validateCharacter } from '../src/validate.ts';

function activeHitbox(character: typeof LANCER_CHARACTER, moveId: number) {
  const move = character.moves.find((candidate) => candidate.id === moveId);
  assert.ok(move, `missing move ${moveId}`);
  const active = move.windows.find((window) => window.kind === 'active');
  assert.ok(active, `missing active window for ${move.name}`);
  const hitbox = active.hitboxes[0];
  assert.ok(hitbox, `missing active hitbox for ${move.name}`);
  return hitbox;
}

function horizontalReach(hitbox: ReturnType<typeof activeHitbox>): number {
  return fx.toFloat(hitbox.offsetX) + fx.toFloat(hitbox.width) / 2;
}

function verticalReach(hitbox: ReturnType<typeof activeHitbox>): number {
  return Math.abs(fx.toFloat(hitbox.offsetY)) + fx.toFloat(hitbox.height) / 2;
}

function startupFrames(character: typeof LANCER_CHARACTER, moveId: number): number {
  const move = character.moves.find((candidate) => candidate.id === moveId);
  assert.ok(move, `missing move ${moveId}`);
  return move.windows
    .filter((window) => window.kind === 'startup')
    .reduce((total, window) => total + window.duration, 0);
}

describe('Lancer character data', () => {
  it('passes content validation', () => {
    assert.deepEqual(validateCharacter(LANCER_CHARACTER), []);
    assert.doesNotThrow(() => assertValidCharacter(LANCER_CHARACTER));
  });

  it('is in the roster exactly when LANCER_IN_ROSTER, and has a baseline-weight duelist profile', () => {
    assert.equal(ALL_CHARACTERS.some((entry) => entry.id === 'lancer' && entry.character === LANCER_CHARACTER), LANCER_IN_ROSTER);
    assert.equal(fx.toFloat(LANCER_CHARACTER.weight), 100);
    assert.equal(LANCER_CHARACTER.moves.length, 5);
  });

  it('has a long forward tilt while its other moves reach less far than Reed', () => {
    assert.ok(horizontalReach(activeHitbox(LANCER_CHARACTER, MoveId.FTILT)) >
      horizontalReach(activeHitbox(REED_CHARACTER, MoveId.FTILT)));
    assert.ok(horizontalReach(activeHitbox(LANCER_CHARACTER, MoveId.JAB)) <
      horizontalReach(activeHitbox(REED_CHARACTER, MoveId.JAB)));
    assert.ok(verticalReach(activeHitbox(LANCER_CHARACTER, MoveId.UAIR)) <
      verticalReach(activeHitbox(REED_CHARACTER, MoveId.UAIR)));
    assert.ok(verticalReach(activeHitbox(LANCER_CHARACTER, MoveId.DAIR)) <
      verticalReach(activeHitbox(REED_CHARACTER, MoveId.DAIR)));
  });

  it('has a Special (Spear Lunge) that out-reaches its forward tilt with a slower startup', () => {
    assert.ok(horizontalReach(activeHitbox(LANCER_CHARACTER, MoveId.SPECIAL)) >
      horizontalReach(activeHitbox(LANCER_CHARACTER, MoveId.FTILT)));
    assert.ok(startupFrames(LANCER_CHARACTER, MoveId.SPECIAL) >
      startupFrames(LANCER_CHARACTER, MoveId.FTILT));
  });
});
