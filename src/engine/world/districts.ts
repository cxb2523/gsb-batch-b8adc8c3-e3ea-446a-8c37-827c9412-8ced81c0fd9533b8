/**
 * Place pieces from LevelDef district data (DistrictPiece in world/levels/types.ts) using prop placement helpers.
 * Returns interior bounds for buildings in the district; world/level.ts merges them into interiorBoxes.
 */

import type { Stage } from './stage';
import { PointLight } from '../three/binds';
import { buildBuilding, type InteriorBox } from './building';
import type { LevelDistrictDef } from './levels/types';

export const buildDistrict = (kit: Stage, district: LevelDistrictDef): InteriorBox[] => {
  const interiors: InteriorBox[] = [];
  for (const piece of district.pieces) {
    const [x, z] = piece.kind === 'fence' || piece.kind === 'line' ? piece.from : piece.at;
    switch (piece.kind) {
      case 'place':
        if (piece.post) kit.notePost(x, z);
        kit.place(piece.name, x, z, piece.yaw ?? 0, { ...piece.opts }, piece.y ?? 0);
        break;
      case 'stack':
        kit.stack(
          x,
          z,
          piece.items.map(([size, color, opts]) => [size, color, { ...opts }]),
          piece.yaw ?? 0,
          piece.jitter ?? 1,
        );
        break;
      case 'stairs':
        kit.stairs(x, z, piece.yaw ?? 0, piece.y ?? 0, { seed: piece.seed ?? 0 });
        break;
      case 'catwalk':
        kit.catwalk(x, z, piece.yaw ?? 0, piece.y ?? 0, { seed: piece.seed ?? 0 });
        break;
      case 'fence':
        kit.fenceRun(x, z, piece.to[0], piece.to[1], piece.seed);
        break;
      case 'light': {
        // Color and falloff match Berth 4 shed ceiling lights
        const light = new PointLight(16_761_994, piece.intensity ?? 34, piece.distance ?? 13, 2);
        light.position.set(x, piece.y, z);
        light.castShadow = false;
        kit.dynRoot.add(light);
        break;
      }
      case 'line': {
        const mat = kit.M(piece.color === 'yellow' ? 'paint_yellow' : 'paint_white'),
          [x1, z1] = piece.to,
          alongX = Math.abs(x1 - x) >= Math.abs(z1 - z),
          start = alongX ? Math.min(x, x1) : Math.min(z, z1),
          end = alongX ? Math.max(x, x1) : Math.max(z, z1),
          dash = piece.dash !== undefined && piece.dash > 0 ? piece.dash : end - start,
          step = dash * 2,
          half = piece.width / 2;
        for (let a = start; a < end - 0.01; a += step) {
          const b = Math.min(end, a + dash);
          // Slightly above ground to avoid z-fighting; far below any foot-blocking height
          if (alongX) kit.slab(mat, a, 0.004, z - half, b, 0.012, z + half);
          else kit.slab(mat, x - half, 0.004, a, x + half, 0.012, b);
        }
        break;
      }
      case 'post':
        kit.box(kit.M('steel_galv'), 0.1, piece.height, 0.1, x, piece.height / 2, z, {
          bevel: 0.01,
        });
        break;
      case 'building':
        interiors.push(buildBuilding(kit, piece));
        break;
    }
  }
  return interiors;
};
