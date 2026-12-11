import { describe, expect, it } from 'vitest';
import { SKYLINE } from './harbour-skyline';
import { LEVEL_DEFS } from './levels';
import { QUAY } from './quay';

/** The far clipping plane of the main camera (MAIN_FAR in render/index.ts); leave a margin of 20 m, including the parts of the blades and ship building that extend beyond the placement point. */
const REACH = 900 - 20;

/** Those points in the distant view that are farthest from the site (x, z on the horizontal plane): the four corners of the land, both ends of the breakwater, the bow and stern sides of each anchored ship, the three corners on the opposite shore far away from the site, the tip of the wind turbine blade, and the three corners of the city far away from the site. */
const extremes = (): Array<readonly [number, number]> => {
  const { land, breakwater, anchorage, farShore, turbines, city } = SKYLINE,
    ships = Object.values(anchorage).flatMap(({ p, heading, len, beam }) =>
      [-1, 1].flatMap((s) =>
        [-1, 1].map(
          (t) =>
            [
              p[0] + (s * len * Math.sin(heading)) / 2 + (t * beam * Math.cos(heading)) / 2,
              p[2] + (s * len * Math.cos(heading)) / 2 - (t * beam * Math.sin(heading)) / 2,
            ] as const,
        ),
      ),
    );
  return [
    [land.x0, land.z0],
    [land.x0, land.z1],
    [QUAY.x, land.z0],
    [QUAY.x, land.z1],
    [breakwater.x + 14, breakwater.z0],
    [breakwater.x + 14, breakwater.z1],
    ...ships,
    [farShore.x0, farShore.z0],
    [farShore.x1, farShore.z0],
    [farShore.x1, farShore.z1],
    ...turbines.zs.flatMap((z) => [[turbines.x, z - 60] as const, [turbines.x, z + 60] as const]),
    [city.x0, city.z0],
    [city.x1, city.z0],
    [city.x0, city.z1],
  ];
};

describe('harbour skyline', () => {
  it('stays inside the far plane from every corner of each harbour level', () => {
    for (const level of Object.values(LEVEL_DEFS)) {
      if (level.base === 'riverbank') continue;
      const { min, max } = level.terrain.nav,
        corners = [
          [min[0], min[1]],
          [min[0], max[1]],
          [max[0], min[1]],
          [max[0], max[1]],
        ];
      for (const [x, z] of extremes())
        for (const [cx, cz] of corners)
          expect(Math.hypot(x - cx!, z - cz!), `${level.id} (${x}, ${z})`).toBeLessThanOrEqual(
            REACH,
          );
    }
  });

  it('keeps the far-shore tanks and chimneys on the far shore', () => {
    const { x0, x1, z0, z1, tanks, chimneys } = SKYLINE.farShore;
    for (const [x, z, r] of [...tanks, ...chimneys.map(([x, z]) => [x, z, 4] as const)]) {
      expect(x - r).toBeGreaterThanOrEqual(x0);
      expect(x + r).toBeLessThanOrEqual(x1);
      expect(z - r).toBeGreaterThanOrEqual(z0);
      expect(z + r).toBeLessThanOrEqual(z1);
    }
  });

  it('spaces the wind turbines wider than two rotor diameters', () => {
    const zs = SKYLINE.turbines.zs;
    for (let i = 1; i < zs.length; i += 1) expect(zs[i]! - zs[i - 1]!).toBeGreaterThanOrEqual(240);
  });
});
