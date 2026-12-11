import { describe, expect, it } from 'vitest';

import {
  buildLurcher,
  buildSpotter,
  LURCHER_DIMS,
  LURCHER_HIT,
  SPOTTER_HIT,
  SPOTTER_LAYOUT,
} from './enemy-models';

const boneNames = (build: ReturnType<typeof buildSpotter>) => build.bones.map((b) => b.name);

describe('enemy models', () => {
  it('give the spotter every bone, slot and extra the flying AI drives', () => {
    const spotter = buildSpotter();
    expect(boneNames(spotter)).toEqual(
      expect.arrayContaining([
        'root',
        'body',
        'rotor0',
        'rotor1',
        'rotor2',
        'rotor3',
        'gimbalYaw',
        'ball',
        'lamp',
        'gun',
        'strobeG',
        'strobeR',
        'strobeW',
      ]),
    );
    expect(spotter.slots).toEqual(['shell', 'metal', 'glow', 'lens']);
    expect(spotter.extra?.slots).toEqual(['disc', 'cone']);
  });

  it('give the lurcher every bone and slot the walking AI drives', () => {
    const lurcher = buildLurcher();
    const legBones = LURCHER_DIMS.legs.flatMap((leg) => [`abd${leg}`, `thigh${leg}`, `shin${leg}`]);
    expect(boneNames(lurcher)).toEqual(
      expect.arrayContaining([
        'root',
        'body',
        'neck',
        'head',
        'turret',
        'gun',
        'antenna',
        'beacon',
        ...legBones,
      ]),
    );
    expect(lurcher.slots).toEqual(['shell', 'metal', 'glow', 'lens']);
  });

  it('keep the hit volumes around the visible bodies', () => {
    const spotter = buildSpotter().geometry.boundingBox!;
    // The altitude radius of the impact ellipse is not greater than the outer limit of the culvert on the diagon Nowhere is the height of the plane.
    expect(SPOTTER_HIT.radius).toBeLessThanOrEqual(Math.hypot(spotter.max.x, spotter.max.z));
    expect(SPOTTER_HIT.radius / SPOTTER_HIT.yScale).toBeGreaterThan(
      (spotter.max.y - spotter.min.y) / 2,
    );
    const lurcher = buildLurcher().geometry.boundingBox!;
    // The back and forth of the body capsule is in the model, and the radius is no wider than the crust.
    expect(LURCHER_HIT.front).toBeLessThan(lurcher.max.z);
    expect(-LURCHER_HIT.back).toBeGreaterThan(lurcher.min.z);
    expect(LURCHER_HIT.upperR).toBeLessThanOrEqual(lurcher.max.x);
  });

  it('leave the lurcher sensor in front of its body capsule, so head shots hit the weak point', () => {
    const bones = buildLurcher().bones,
      at = (name: string) => bones.find((b) => b.name === name)!.world,
      head = at('head'),
      capsuleY = at('body')[1] + LURCHER_HIT.upperY,
      dy = head[1] - capsuleY;
    // It's in the beginning of the case, Judging from the point in the case of a case, which is in the case of a case of a case, in which the case of a case, the case of a case of a case, Breakdown of the case, or, in the case of a case, in the case of a case, in the case of a case of a case, in which the case of a case, the case of a case, in the case of a case of a case, in which the case of a case Prepared in the case of a case of a case, in the case of a case, the case of a case, in the case of a case where the case of a case, in the case of a case of a case, the case of a case, in the case of a case of a case which the case is not in the case of a case of a case, in the case of the case of a case of a case, in the case of the case of the case of the case of the case of a which the case of the case of the case of the case of the  to the case of the case of the   from the  from the  to the  from the
    const weakFront = head[2] + LURCHER_HIT.weakRadius,
      bodyFront =
        Math.abs(dy) < LURCHER_HIT.upperR
          ? LURCHER_HIT.front + Math.sqrt(LURCHER_HIT.upperR ** 2 - dy ** 2)
          : -Infinity;
    expect(weakFront).toBeGreaterThan(bodyFront);
  });

  it('cover the spotter ducts out past their centre line', () => {
    // An ellipse is a horizontal radius at the height of the culvert, covering the outer side of the culvert. Medium
    const [x, y, z] = SPOTTER_LAYOUT.rotors[0],
      dy = (y + SPOTTER_HIT.yOffset) * SPOTTER_HIT.yScale,
      reach = Math.sqrt(SPOTTER_HIT.radius ** 2 - dy ** 2);
    expect(reach).toBeGreaterThan(Math.hypot(x, z) + 0.08);
  });
});
