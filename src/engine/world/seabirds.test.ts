import { describe, expect, it } from 'vitest';
import { shipEnvelope } from './cargo-ship-berth';
import { craneEnvelope } from './quay-crane';
import { CRANE_SITES } from './quay-crane-kit';
import { FLOCKS, PATH_SHAPE } from './seabirds';

/** Several ranges occupied by cargo ships (shipEnvelope in world/cargo-ship-berth.ts). */
const SHIPS = shipEnvelope();
/** Several ranges occupied by two cranes (craneEnvelope in world/quay-crane.ts). */
const CRANES = [...craneEnvelope(CRANE_SITES.main.zc), ...craneEnvelope(CRANE_SITES.second.zc)];
/** Half a wingspan. */
const WING = 0.76;

/** The range to which a flock of birds may fly: the range at the center of the flight path plus the swing of the flight path and half the wingspan. */
const reach = ({ box, radius }: (typeof FLOCKS)[number]) => {
  const r = radius[1],
    pad = (k: number) => r * k + WING;
  return [
    box[0]! - pad(PATH_SHAPE.x),
    box[2]! - pad(PATH_SHAPE.y),
    box[4]! - pad(PATH_SHAPE.z),
    box[1]! + pad(PATH_SHAPE.x),
    box[3]! + pad(PATH_SHAPE.y),
    box[5]! + pad(PATH_SHAPE.z),
  ];
};
/** Do the two [x0, y0, z0, x1, y1, z1] boxes overlap? */
const overlap = (a: number[], b: number[]) =>
  [0, 1, 2].every((i) => a[i]! < b[i + 3]! && b[i]! < a[i + 3]!);

describe('seabirds', () => {
  it('keeps every flock clear of the cargo ship and the crane', () => {
    for (const flock of FLOCKS) {
      for (const part of SHIPS)
        expect(overlap(reach(flock), part), JSON.stringify(flock.box)).toBe(false);
      for (const part of CRANES)
        expect(overlap(reach(flock), part), JSON.stringify(flock.box)).toBe(false);
    }
  });
});
