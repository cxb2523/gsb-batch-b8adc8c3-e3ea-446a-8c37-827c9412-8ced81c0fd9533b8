import { describe, expect, it } from 'vitest';
import { EMP, GRENADE, onContact, stepGrenade, type GrenadeState } from './grenades';

const launch = (): GrenadeState => ({
  pos: { x: 0, y: 1.6, z: 0 },
  vel: { x: 0, y: 0, z: -GRENADE.speed },
  travelled: 0,
  age: 0,
});

describe('grenades', () => {
  it('follows a falling arc', () => {
    let g = launch();
    for (let i = 0; i < 30; i += 1) g = stepGrenade(g, 1 / 60).next;
    expect(g.pos.z).toBeCloseTo(-GRENADE.speed * 0.5, 0);
    expect(g.pos.y).toBeLessThan(1.6);
    expect(g.vel.y).toBeCloseTo(-GRENADE.gravity * 0.5, 1);
    expect(g.travelled).toBeGreaterThan(13);
  });

  it('is a dud before it has flown the arming distance', () => {
    const near = stepGrenade(launch(), 0.05).next;
    expect(onContact(near)).toBe('dud');
    let far = launch();
    for (let i = 0; i < 10; i += 1) far = stepGrenade(far, 0.05).next;
    expect(onContact(far)).toBe('explode');
  });
});

describe('emp throw', () => {
  it('lobs up first, then comes down a dozen metres out', () => {
    let g: GrenadeState = {
      pos: { x: 0, y: 1.4, z: 0 },
      vel: { x: 0, y: EMP.lift, z: -EMP.speed },
      travelled: 0,
      age: 0,
    };
    let peak = g.pos.y;
    while (g.pos.y > 0 && g.age < EMP.fuse) {
      g = stepGrenade(g, 1 / 60).next;
      peak = Math.max(peak, g.pos.y);
    }
    expect(peak).toBeGreaterThan(2);
    expect(-g.pos.z).toBeGreaterThan(12);
    expect(-g.pos.z).toBeLessThan(25);
  });
});
