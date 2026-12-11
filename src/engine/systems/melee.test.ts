import { describe, expect, it } from 'vitest';
import { pickMeleeTarget } from './melee';

const reach = { range: 2.4, coneCos: Math.cos((55 * Math.PI) / 180), below: 1.8, above: 0.8 };
const eye = { x: 0, y: 1.6, z: 0 };
const at = (x: number, y: number, z: number, alive = true) => ({ alive, x, y, z });

describe('pickMeleeTarget', () => {
  it('hits the nearest live enemy in front', () => {
    const list = [at(0, 0.6, -2.2), at(0.3, 0.6, -1.2), at(0, 0.6, -0.8, false)];
    expect(pickMeleeTarget(list, eye, 0, -1, reach)).toBe(1);
  });

  it('misses enemies behind, beside, too far or too high', () => {
    const list = [at(0, 0.6, 1.5), at(2, 0.6, -0.3), at(0, 0.6, -3), at(0, 3, -1), at(0.1, 3, 0.1)];
    expect(pickMeleeTarget(list, eye, 0, -1, reach)).toBe(-1);
  });

  it('hits an enemy pressed against the player whatever the angle', () => {
    expect(pickMeleeTarget([at(0.1, 0.6, 0.2)], eye, 0, -1, reach)).toBe(0);
  });
});
