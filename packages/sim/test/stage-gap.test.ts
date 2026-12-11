// Regression: voluntary movement used to clamp to the *nearest* platform's
// x-range, so a fighter could never walk or air-drift into a gap between
// two slabs (The Undercroft's 160-unit chasm acted like floor). Only the
// stage's outer extent may block controlled movement.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { BUTTON_JUMP, makeInputFrame } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { THE_SPIRE_ARENA } from '../../content/src/arenas/the-spire/data.ts';
import { THE_UNDERCROFT_ARENA } from '../../content/src/arenas/the-undercroft/data.ts';

const CHARACTERS = [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER];
const IDLE = makeInputFrame();
const LEFT = makeInputFrame(0, -fx.ONE);
const RIGHT = makeInputFrame(0, fx.ONE);
const CHASM_MAX = 80;

function settledUndercroft(): Sim {
  const sim = new Sim(1, 2, CHARACTERS, THE_UNDERCROFT_ARENA);
  for (let i = 0; i < 200; i++) sim.advance([IDLE, IDLE]);
  assert.ok(sim.getFighter(0).grounded);
  return sim;
}

describe('Sim: gaps between slabs', () => {
  it('a fighter walking into the Undercroft chasm falls through it', () => {
    const sim = settledUndercroft();
    const toward = sim.getFighter(0).posX > 0 ? LEFT : RIGHT;
    let lowestY = 0;
    for (let i = 0; i < 200; i++) {
      sim.advance([toward, IDLE]);
      lowestY = Math.min(lowestY, fx.toFloat(sim.getFighter(0).posY));
    }
    assert.ok(lowestY < -50, `fighter should have dropped below the floor, lowest y=${lowestY}`);
  });

  it('a fighter air-drifting over the chasm is not snapped back onto a slab', () => {
    const sim = settledUndercroft();
    const toward = sim.getFighter(0).posX > 0 ? LEFT : RIGHT;
    while (Math.abs(fx.toFloat(sim.getFighter(0).posX)) > CHASM_MAX + 40) sim.advance([toward, IDLE]);
    sim.advance([makeInputFrame(BUTTON_JUMP, toward.stickX), IDLE]);
    for (let i = 0; i < 40; i++) sim.advance([toward, IDLE]);
    const x = Math.abs(fx.toFloat(sim.getFighter(0).posX));
    assert.ok(x < CHASM_MAX, `fighter should be over the chasm, |x|=${x}`);
  });

  it('the stage outer edge still stops a walking fighter', () => {
    const sim = settledUndercroft();
    const outward = sim.getFighter(0).posX > 0 ? RIGHT : LEFT;
    for (let i = 0; i < 300; i++) sim.advance([outward, IDLE]);
    const f = sim.getFighter(0);
    assert.ok(f.grounded);
    assert.equal(Math.abs(fx.toFloat(f.posX)), 560);
  });

  it('walking off the edge of an upper platform drops the fighter instead of hovering', () => {
    // Over the Spire's ground floor, so the old nearest-platform clamp
    // kept the fighter "grounded" in mid-air past the tier-1 edge.
    const sim = new Sim(1, 2, CHARACTERS, THE_SPIRE_ARENA);
    for (let i = 0; i < 200; i++) sim.advance([IDLE, IDLE]);
    // Jump up onto tier 1 (y=80, x 60..160) and walk off its right edge.
    const tierEdge = 160;
    while (fx.toFloat(sim.getFighter(0).posX) > 130) sim.advance([LEFT, IDLE]);
    for (let jump = 0; jump < 2; jump++) {
      sim.advance([makeInputFrame(BUTTON_JUMP), IDLE]);
      for (let i = 0; i < 20; i++) sim.advance([IDLE, IDLE]);
    }
    for (let i = 0; i < 90; i++) sim.advance([IDLE, IDLE]);
    assert.equal(fx.toFloat(sim.getFighter(0).posY), 80, 'fighter should stand on tier 1');
    for (let i = 0; i < 120; i++) sim.advance([RIGHT, IDLE]);
    const f = sim.getFighter(0);
    assert.ok(fx.toFloat(f.posX) > tierEdge, 'fighter walked past the tier edge');
    assert.ok(fx.toFloat(f.posY) < 80, `fighter should have fallen, y=${fx.toFloat(f.posY)}`);
  });
});
