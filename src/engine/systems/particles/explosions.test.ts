import { describe, expect, it } from 'vitest';
import { createEmitters, type BorrowedLight } from './emitters';
import { createExplosions } from './explosions';
import { ParticleStore } from './store';

/** Per-test RNG (not affected by test order). */
const seeded = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16_807) % 2_147_483_647) / 2_147_483_647;
};
const still = { x: 0, y: 0, z: 0 };

describe('explosions', () => {
  const setup = (floorY: number) => {
    const glow = new ParticleStore(400),
      log = { smoke: 0, decals: [] as string[], flashes: 0, smolder: 0, sparks: 0 },
      boom = createExplosions({
        glow,
        rand: seeded(5),
        smoke: () => (log.smoke += 1),
        sparks: (_p, _n, c) => (log.sparks += c),
        debris: () => {},
        decal: (_p, _n, kind) => log.decals.push(kind),
        floorBelow: () => floorY,
        flash: () => (log.flashes += 1),
        smolder: () => (log.smolder += 1),
      });
    return { glow, log, boom };
  };

  it('flashes, burns a short fireball that is gone within half a second, and leaves smoke', () => {
    const { glow, log, boom } = setup(0);
    boom({ x: 0, y: 0.3, z: 0 }, 1);
    expect(glow.count).toBeGreaterThan(3);
    expect(log.flashes).toBeGreaterThan(0);
    expect(log.smoke).toBeGreaterThan(5);
    expect(log.sparks).toBeGreaterThan(0);
    for (let t = 0; t < 0.5; t += 1 / 60) glow.step(1 / 60, still, t);
    expect(glow.count).toBe(0);
  });

  it('scorches the ground and smoulders only when it goes off near the ground', () => {
    const near = setup(0);
    near.boom({ x: 0, y: 0.3, z: 0 }, 1);
    expect(near.log.decals).toEqual(['scorch']);
    expect(near.log.smolder).toBe(1);
    const high = setup(0);
    high.boom({ x: 0, y: 10, z: 0 }, 1);
    expect(high.log.decals).toEqual([]);
    expect(high.log.smolder).toBe(0);
  });
});

describe('emitters', () => {
  const setup = () => {
    const smokeStore = new ParticleStore(400),
      glow = new ParticleStore(400),
      log = { puffs: 0, ripples: 0, lights: 0, released: 0 },
      light: BorrowedLight = { set: () => (log.lights += 1), release: () => (log.released += 1) },
      em = createEmitters({
        smokeStore,
        glow,
        rand: seeded(9),
        smoke: () => (log.puffs += 1),
        floorBelow: () => 0,
        ripple: () => (log.ripples += 1),
        light: () => light,
      });
    return { em, log, glow, smokeStore };
  };

  it('keeps emitting at the same rate whatever the frame rate', () => {
    const a = setup(),
      b = setup();
    a.em.add({ x: 0, y: 0, z: 0 }, 'steam');
    b.em.add({ x: 0, y: 0, z: 0 }, 'steam');
    for (let t = 0; t < 3; t += 1 / 30) a.em.update(1 / 30);
    for (let t = 0; t < 3; t += 1 / 144) b.em.update(1 / 144);
    expect(a.log.puffs).toBeGreaterThan(30);
    expect(Math.abs(a.log.puffs - b.log.puffs) / a.log.puffs).toBeLessThan(0.25);
  });

  it('stops after its time, and a fire gives its light back', () => {
    const { em, log } = setup();
    em.add({ x: 0, y: 0, z: 0 }, 'fire', 1);
    for (let t = 0; t < 1.5; t += 1 / 60) em.update(1 / 60);
    expect(em.count).toBe(0);
    expect(log.lights).toBeGreaterThan(0);
    expect(log.released).toBe(1);
  });

  it('drips land on the floor as ripples after the free-fall time', () => {
    const { em, log } = setup(),
      h = em.add({ x: 0, y: 2, z: 0 }, 'drip');
    // ~0.64 s free fall for 2 m; at 0.5 s nothing has landed yet
    for (let t = 0; t < 0.5; t += 1 / 60) em.update(1 / 60);
    expect(log.ripples).toBe(0);
    for (let t = 0; t < 3; t += 1 / 60) em.update(1 / 60);
    expect(log.ripples).toBeGreaterThan(1);
    h.stop();
    expect(h.active).toBe(false);
  });
});
