// The Special button (issue #84): BUTTON_SPECIAL starts each character's
// MoveId.SPECIAL on the ground and in the air, and every special is the
// committal move of its kit -- slower to start, longer-reaching and
// harder-hitting than the forward tilt, with a long endlag. Reach is
// asserted through the real Sim.advance() loop (see hitbox-geometry.test.ts
// for why: the 100x hitbox-scale bug passed every hand-built hit test).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField } from '../src/sim.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_SPECIAL, type InputFrame } from '../src/types.ts';
import { hashStateBuffer } from '../src/hash.ts';
import * as fx from '../src/math/fixed.ts';
import { MoveId, findMove, moveTotalDuration, type CharacterData, type MoveDef } from '../src/moves/types.ts';
import { ALL_CHARACTERS } from '../../content/src/characters.ts';

const F = { POS_X: 0, POS_Y: 1, VEL_X: 2, VEL_Y: 3, FACING: 5, GROUNDED: 6 };
const NEUTRAL = makeInputFrame(0, 0, 0);
const SPECIAL = makeInputFrame(BUTTON_SPECIAL, 0, 0);
const FTILT = makeInputFrame(BUTTON_ATTACK, fx.ONE, 0);

function pin(sim: Sim, index: number, posX: fx.Fixed, posY: fx.Fixed, facing: 1 | -1, grounded: boolean): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = (sim as any).data as Int32Array;
  const base = index * FighterField.FIELD_COUNT;
  d[base + F.POS_X] = posX as number;
  d[base + F.POS_Y] = posY as number;
  d[base + F.VEL_X] = 0;
  d[base + F.VEL_Y] = 0;
  d[base + F.FACING] = facing;
  d[base + F.GROUNDED] = grounded ? 1 : 0;
}

function newSim(character: CharacterData): Sim {
  return new Sim(1, 2, [character, character] as const, undefined, { winCondition: 'stocks', startingStocks: 3 });
}

function specialOf(character: CharacterData): MoveDef {
  const move = findMove(character, MoveId.SPECIAL);
  assert.ok(move, `${character.name} has no special`);
  return move;
}

function windowLength(move: MoveDef, kind: 'startup' | 'active' | 'endlag'): number {
  return move.windows.filter((w) => w.kind === kind).reduce((n, w) => n + w.duration, 0);
}

function firstHitbox(move: MoveDef) {
  const box = move.windows.flatMap((w) => w.hitboxes)[0];
  assert.ok(box, `${move.name} has no hitbox`);
  return box;
}

/** Plays `input` from the attacker (grounded at the origin, facing right)
 * against a defender held at `defenderX`; returns the defender's percent
 * once the move has fully played out. */
function percentDealt(character: CharacterData, input: InputFrame, move: MoveDef, defenderX: fx.Fixed): number {
  const sim = newSim(character);
  for (let i = 0; i < moveTotalDuration(move) + 2; i++) {
    pin(sim, 0, 0, 0, 1, true);
    pin(sim, 1, defenderX, 0, -1, true);
    sim.advance([input, NEUTRAL]);
  }
  return fx.toFloat(sim.getFighter(1).percent);
}

/** Far edge of the special's hitbox plus most of the defender's half-width:
 * a defender standing here only overlaps the hitbox by a sliver. */
function specialFarRange(character: CharacterData): fx.Fixed {
  const box = firstHitbox(specialOf(character));
  const reach = fx.add(box.offsetX, fx.div(box.width, fx.fromInt(2)));
  const sliver = fx.fromInt(1);
  return fx.add(reach, fx.sub(fx.div(character.hurtboxWidth, fx.fromInt(2)), sliver));
}

describe('Special move: every character has one, and it is a commitment', () => {
  for (const { id, character } of ALL_CHARACTERS) {
    it(`${id}: special is slower, bigger, longer and stronger than its forward tilt`, () => {
      const special = specialOf(character);
      const ftilt = findMove(character, MoveId.FTILT);
      assert.ok(ftilt);
      const s = firstHitbox(special);
      const t = firstHitbox(ftilt);
      const startup = windowLength(special, 'startup');
      assert.ok(startup >= 12 && startup <= 20, `${id}: special startup ${startup} outside 12-20 frames`);
      assert.ok(startup > windowLength(ftilt, 'startup'), `${id}: special must start slower than ftilt`);
      assert.ok(windowLength(special, 'active') > windowLength(ftilt, 'active'), `${id}: special active window must be longer`);
      assert.ok(windowLength(special, 'endlag') > windowLength(ftilt, 'endlag'), `${id}: special endlag must be longer`);
      assert.ok(fx.mul(s.width, s.height) > fx.mul(t.width, t.height), `${id}: special hitbox must be bigger`);
      assert.ok(s.damage > t.damage, `${id}: special must deal more damage`);
      assert.ok(s.baseKnockback > t.baseKnockback && s.knockbackGrowth > t.knockbackGrowth, `${id}: special must launch harder`);
    });
  }
  const names = ALL_CHARACTERS.map(({ character }) => specialOf(character).name);
  it('each special has its own name', () => {
    assert.equal(new Set(names).size, names.length, `duplicate special names: ${names.join(', ')}`);
  });
});

describe('Special move: BUTTON_SPECIAL starts it', () => {
  const character = ALL_CHARACTERS[0]!.character;
  it('on the ground', () => {
    const sim = newSim(character);
    pin(sim, 0, 0, 0, 1, true);
    pin(sim, 1, fx.fromInt(500), 0, -1, true);
    sim.advance([SPECIAL, NEUTRAL]);
    const f = sim.getFighter(0);
    assert.equal(f.state, FighterStateId.ATTACK);
    assert.equal(f.moveId, MoveId.SPECIAL);
  });
  it('in the air', () => {
    const sim = newSim(character);
    pin(sim, 0, 0, fx.fromInt(60), 1, false);
    pin(sim, 1, fx.fromInt(500), 0, -1, true);
    sim.advance([SPECIAL, NEUTRAL]);
    const f = sim.getFighter(0);
    assert.equal(f.grounded, false);
    assert.equal(f.moveId, MoveId.SPECIAL);
  });
});

describe('Special move: connects at its intended range', () => {
  for (const { id, character } of ALL_CHARACTERS) {
    it(`${id}: hits a fighter at the far edge of its reach, where the forward tilt whiffs`, () => {
      const special = specialOf(character);
      const ftilt = findMove(character, MoveId.FTILT);
      assert.ok(ftilt);
      const range = specialFarRange(character);
      assert.equal(percentDealt(character, SPECIAL, special, range), fx.toFloat(firstHitbox(special).damage));
      assert.equal(percentDealt(character, FTILT, ftilt, range), 0);
    });
    it(`${id}: hits a fighter centred on its hitbox and misses one well beyond its reach`, () => {
      const special = specialOf(character);
      const box = firstHitbox(special);
      assert.ok(percentDealt(character, SPECIAL, special, box.offsetX) > 0);
      assert.equal(percentDealt(character, SPECIAL, special, fx.add(specialFarRange(character), fx.fromInt(4))), 0);
    });
  }
});

describe('Special move: determinism', () => {
  it('two runs of a special-heavy input stream produce identical hashes', () => {
    const run = (): string[] => {
      const characters = ALL_CHARACTERS.map(({ character }) => character);
      const sim = new Sim(77, characters.length, characters, undefined, { winCondition: 'stocks', startingStocks: 3 });
      const buf = sim.createStateBuffer();
      const hashes: string[] = [];
      for (let t = 0; t < 600; t++) {
        const inputs = characters.map((_, i) =>
          makeInputFrame((t + i * 5) % 37 === 0 ? BUTTON_SPECIAL : 0, (t + i * 11) % 90 < 45 ? fx.ONE : fx.neg(fx.ONE), 0),
        );
        sim.advance(inputs);
        sim.saveState(buf);
        hashes.push(hashStateBuffer(buf));
      }
      return hashes;
    };
    assert.deepEqual(run(), run());
  });
});
