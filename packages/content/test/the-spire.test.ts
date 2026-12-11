// The Spire-specific geometry checks: a narrow, tall tower -- one solid
// ground floor wide enough to hold all 20 spawns, with raised pass-through
// tiers stacked above it, each narrower than the floor and mirrored around
// x=0. These are properties specific to this stage's design, on top of the
// generic checks in arenas.test.ts and spawn-clearance.test.ts that already
// run against every registered arena including this one.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { THE_SPIRE_ARENA } from '../src/arenas/the-spire/data.ts';
import * as fx from '../../sim/src/math/fixed.ts';

describe('The Spire', () => {
  it('is registered with a stable id', async () => {
    const { ALL_ARENAS } = await import('../src/arenas.ts');
    const entry = ALL_ARENAS.find((a) => a.arena === THE_SPIRE_ARENA);
    assert.ok(entry, 'The Spire is not registered in ALL_ARENAS');
    assert.equal(entry!.id, 'the-spire');
  });

  it('has one solid ground floor at y=0, and every raised platform is above it and pass-through', () => {
    const [ground, ...raised] = THE_SPIRE_ARENA.platforms;
    assert.ok(ground, 'The Spire has no platforms');
    assert.equal(ground.kind, undefined, 'the ground floor should be solid (no kind), not pass-through');
    assert.equal(fx.toFloat(ground.y), 0, 'the first platform should be the ground floor at y=0');
    assert.ok(raised.length > 0, 'The Spire should have raised platforms above the ground floor');
    for (const p of raised) {
      assert.ok(fx.toFloat(p.y) > 0, `raised platform at y=${fx.toFloat(p.y)} must be above the ground floor`);
      assert.equal(p.kind, 'pass-through', 'every raised platform must be pass-through so it cannot be camped');
    }
  });

  it('has five raised platforms stacked in three tiers', () => {
    // The header comment used to say "four tiers"; the data (and its own
    // per-platform comments) have always been Tier 1, 2 and 3: two flanking
    // platforms at each of the first two heights, then a single top perch.
    const raised = THE_SPIRE_ARENA.platforms.slice(1);
    const heights = new Set(raised.map((p) => fx.toFloat(p.y)));
    assert.equal(raised.length, 5, 'expected five raised platforms');
    assert.equal(heights.size, 3, 'expected the raised platforms at three distinct heights');
  });

  it('the solid ground floor is wide enough to hold all 20 spawns', () => {
    const ground = THE_SPIRE_ARENA.platforms[0]!;
    const floorMinX = fx.toFloat(ground.minX);
    const floorMaxX = fx.toFloat(ground.maxX);
    assert.equal(THE_SPIRE_ARENA.spawnPoints.length, 20);
    THE_SPIRE_ARENA.spawnPoints.forEach((spawn, i) => {
      const x = fx.toFloat(spawn.x);
      assert.ok(x >= floorMinX && x <= floorMaxX, `spawn ${i} at x=${x} is off the ground floor [${floorMinX},${floorMaxX}]`);
    });
  });

  it('every raised platform is narrower than the ground floor', () => {
    const [ground, ...raised] = THE_SPIRE_ARENA.platforms;
    const floorWidth = fx.toFloat(ground!.maxX) - fx.toFloat(ground!.minX);
    for (const p of raised) {
      const width = fx.toFloat(p.maxX) - fx.toFloat(p.minX);
      assert.ok(width < floorWidth, `platform @y=${fx.toFloat(p.y)} is ${width} wide, not narrower than the ${floorWidth}-wide ground floor`);
    }
  });

  it('the raised platforms are left/right symmetric around x=0', () => {
    const raised = THE_SPIRE_ARENA.platforms.filter((p) => fx.toFloat(p.y) !== 0);
    for (const p of raised) {
      const minX = fx.toFloat(p.minX);
      const maxX = fx.toFloat(p.maxX);
      const mirrored = raised.find((q) => {
        const qMinX = fx.toFloat(q.minX);
        const qMaxX = fx.toFloat(q.maxX);
        return fx.toFloat(q.y) === fx.toFloat(p.y) && Math.abs(qMinX - -maxX) < 1e-6 && Math.abs(qMaxX - -minX) < 1e-6;
      });
      assert.ok(mirrored, `platform [${minX},${maxX}]@y=${fx.toFloat(p.y)} has no left/right mirror (apex platforms spanning x=0 are exempt via self-match)`);
    }
  });
});
