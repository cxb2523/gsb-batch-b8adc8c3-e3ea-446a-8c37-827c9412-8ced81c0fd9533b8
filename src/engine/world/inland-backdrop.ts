/**
 * View of Riverbank Level (LevelDef.base 'riverbank'): In place of the harbor skyline, it is surrounded by industrial areas inland.
 * - Land: A large piece of flat land covers the sea in the distance, leaving a river about 60 m wide in the east and a low embankment on the other side;
 * - There is a circle of low factories and warehouses in the distance, a few taller buildings with scattered windows, red lights flashing on top of several chimneys, and a row of transmission towers to the west.
 * All simple squares and columns, transformed into silhouettes by fog and twilight.
 */
import type { Material } from '../three/binds';
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from '../three/binds';
import type { GameContext } from '../context';
import { createRng, makeBoxGeometry, makeTubeGeometry } from '../core/prelude';
import { PropBuilder } from '../props/kit';
import type { Lamps } from './lamps';
import type { LevelTerrainDef } from './levels/types';

/** How far is the opposite bank from the west bank (quayX of the level): the width of the river. */
const RIVER_WIDTH = 62;
/** The height of the dry ground cover from the level ground: any lower and farther away will compete with the wet ground for depth (depth buffer 24 bits) and flicker. */
const COVER_Y = 0.05;
/** The distance range (m) between the distant view and the center of the field. If it is too close, it will block the view of the field, and if it is too far, it will be swallowed up by the fog. */
const RING_MIN = 170;
const RING_MAX = 470;

const flatGround = (
  material: Material,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
): Mesh => {
  const geo = new PlaneGeometry(x1 - x0, z1 - z0, 1, 1)
    .rotateX(-Math.PI / 2)
    .translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const mesh = new Mesh(geo, material);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
};

export const levelInlandBackdrop = function levelInlandBackdrop(
  ctx: GameContext,
  lamps: Lamps,
  terrain: Pick<LevelTerrainDef, 'min' | 'max' | 'quayX'>,
): Group {
  // From the west bank to the edge of the coastline (the coastline shared by the levels is within 0.65 m from quayX), there is a river across the other bank
  const NEAR_BANK_X = terrain.quayX - 0.7,
    FAR_BANK_X = terrain.quayX + RIVER_WIDTH,
    [mapMinX, mapMinZ] = terrain.min,
    [, mapMaxZ] = terrain.max;
  const root = new Group();
  root.name = 'inland';
  // The ground in the distance: a little below the level ground (y 0), covered by the level ground nearby; the sea surface is at seaY (-1.6), covered by it
  const groundMat = new MeshStandardMaterial({ color: 0x4b4f54, roughness: 0.95, metalness: 0 });
  groundMat.name = 'inland_ground';
  root.add(
    flatGround(groundMat, -900, NEAR_BANK_X, -900, 900, -0.03),
    flatGround(groundMat, FAR_BANK_X, 900, -900, 900, 0.6),
  );
  // The dock ground (world/apron.ts) was completely wet and reflective in the rain, and the outside of the river bank checkpoint looked like water from the inside.
  // A layer of dry flat land is built around the site (LevelDef.terrain), leaving only the site itself and the river to the east.
  root.add(
    flatGround(groundMat, -170, mapMinX, -170, 170, COVER_Y),
    flatGround(groundMat, mapMinX, NEAR_BANK_X, -170, mapMinZ, COVER_Y),
    flatGround(groundMat, mapMinX, NEAR_BANK_X, mapMaxZ, 170, COVER_Y),
  );
  const bank = new Mesh(
    makeBoxGeometry(2, 2.4, 1800).translate(FAR_BANK_X - 1, -0.6, 0),
    groundMat,
  );
  bank.matrixAutoUpdate = false;
  root.add(bank);

  // 远处只看得到剪影：按 4 个象限分批合并，避免 360° 整圈合在一个包围球里无法视锥剔除
  const buckets = [
      new PropBuilder(ctx, 51_707),
      new PropBuilder(ctx, 51_709),
      new PropBuilder(ctx, 51_711),
      new PropBuilder(ctx, 51_713),
    ],
    bucketAt = (x: number, z: number): PropBuilder => buckets[(x >= 0 ? 1 : 0) | (z >= 0 ? 2 : 0)]!,
    flat = { ground: 0, streaks: 0, grain: 0, blotch: 0.15 },
    rand = createRng(51_707),
    between = (lo: number, hi: number): number => lo + (hi - lo) * rand(),
    inRiver = (x: number, halfSpan: number): boolean =>
      x + halfSpan > NEAR_BANK_X - 6 && x - halfSpan < FAR_BANK_X + 6,
    warmWindow = [1.9, 1.25, 0.6],
    coolWindow = [0.7, 0.95, 1.3];

  // Factory buildings and warehouses: with architectural silhouette details (high-rise building setback core tube + antenna + aviation red light + window light strip; factory lighting skylight + roof equipment + loading and unloading warm lights) to avoid the blocky appearance of the white mold
  let placed = 0;
  for (let tries = 0; placed < 64 && tries < 400; tries += 1) {
    const angle = rand() * Math.PI * 2,
      dist = between(RING_MIN, RING_MAX),
      x = Math.cos(angle) * dist,
      z = Math.sin(angle) * dist,
      tall = rand() < 0.22,
      width = tall ? between(14, 26) : between(24, 60),
      depth = tall ? between(14, 24) : between(16, 38),
      height = tall ? between(24, 48) : between(6.5, 15),
      yaw = rand() < 0.75 ? 0 : between(-0.35, 0.35);
    if (inRiver(x, Math.max(width, depth) / 2)) {
      continue;
    }
    placed += 1;
    const b = bucketAt(x, z);
    // 压低远景反照率，在暮色逆光雾里呈沉稳深蓝灰剪影而非灰白占位体
    const shade = between(0.26, 0.44),
      trimShade = shade * 0.78,
      base = x > FAR_BANK_X ? 0.6 : 0;
    const placePart = (
      mat: string,
      w: number,
      h: number,
      d: number,
      lx: number,
      ly: number,
      lz: number,
      col: [number, number, number],
    ) => {
      const g = makeBoxGeometry(w, h, d).translate(lx, ly, lz);
      if (yaw !== 0) g.rotateY(yaw);
      b.add(mat, g.translate(x, base, z), col, flat);
    };
    // main body
    placePart('concrete_dirty', width, height, depth, 0, height / 2, 0, [
      shade * 0.88,
      shade * 0.94,
      shade * 1.04,
    ]);
    // Pressing edge of roof parapet (breaking the upper edge of pure cube)
    placePart('steel_dark', width + 0.6, 0.9, depth + 0.6, 0, height + 0.45, 0, [
      trimShade,
      trimShade * 1.02,
      trimShade * 1.08,
    ]);

    if (tall) {
      // Setback core tube at the top of the high-rise building + machine room + antenna mast
      const cw = width * between(0.45, 0.68),
        cd = depth * between(0.45, 0.68),
        ch = between(3.5, 8.5);
      placePart('steel_dark', cw, ch, cd, between(-2, 2), height + ch / 2, between(-2, 2), [
        trimShade * 0.95,
        trimShade,
        trimShade * 1.08,
      ]);
      if (rand() < 0.65) {
        const mastH = between(6, 13);
        const mg = makeTubeGeometry(0.14, 0.32, mastH, 6, false).translate(
          x,
          base + height + ch + mastH / 2,
          z,
        );
        b.add('steel_dark', mg, [0.28, 0.3, 0.34], flat);
        // aviation obstruction red light
        lamps.add(
          makeBoxGeometry(0.65, 0.65, 0.65).translate(x, base + height + ch + mastH + 0.3, z),
          [3.6, 0.25, 0.16],
          1.9,
          placed * 0.37,
          0.3,
        );
      }
      // Bright windows of high-rise buildings (horizontal zoning + higher contrast, so that the high-rise buildings in the distance have a real city/port area night view level)
      const facing = Math.atan2(-z, -x),
        nx = Math.cos(facing),
        nz = Math.sin(facing),
        faceX = Math.abs(nx) > Math.abs(nz),
        span = faceX ? depth : width,
        offset = (faceX ? width : depth) / 2 + 0.12;
      for (let row = 3.2; row < height - 2.2; row += 3.0) {
        const floorLit = rand() < 0.42;
        for (let col = -span / 2 + 2.2; col < span / 2 - 1.8; col += 2.5) {
          if (rand() > (floorLit ? 0.55 : 0.12)) {
            continue;
          }
          const wx = faceX ? x + Math.sign(nx) * offset : x + col,
            wz = faceX ? z + col : z + Math.sign(nz) * offset;
          lamps.add(
            makeBoxGeometry(faceX ? 0.14 : 1.55, 1.05, faceX ? 1.55 : 0.14).translate(
              wx,
              base + row,
              wz,
            ),
            rand() < 0.78 ? [2.4, 1.55, 0.72] : [0.85, 1.15, 1.65],
            0,
          );
        }
      }
    } else {
      // Low factory building: vertical lighting skylight on the roof (clerestory monitor) + equipment box + occasionally a row of factory high window light strips
      const monW = width * between(0.65, 0.85),
        monD = depth * between(0.24, 0.38),
        monH = between(1.8, 3.4);
      placePart('steel_dark', monW, monH, monD, 0, height + monH / 2, 0, [
        trimShade * 0.9,
        trimShade * 0.95,
        trimShade * 1.05,
      ]);
      if (rand() < 0.55) {
        placePart(
          'steel_dark',
          between(3.5, 7.5),
          between(1.8, 3.4),
          between(3.5, 6.5),
          between(-width * 0.28, width * 0.28),
          height + 1.4,
          between(-depth * 0.25, depth * 0.25),
          [trimShade, trimShade, trimShade * 1.06],
        );
      }
      if (rand() < 0.45) {
        const facing = Math.atan2(-z, -x),
          nx = Math.cos(facing),
          nz = Math.sin(facing),
          faceX = Math.abs(nx) > Math.abs(nz),
          span = faceX ? depth : width,
          offset = (faceX ? width : depth) / 2 + 0.12;
        for (let col = -span / 2 + 4; col < span / 2 - 3; col += 5.5) {
          if (rand() > 0.5) continue;
          const wx = faceX ? x + Math.sign(nx) * offset : x + col,
            wz = faceX ? z + col : z + Math.sign(nz) * offset;
          lamps.add(
            makeBoxGeometry(faceX ? 0.14 : 2.6, 0.9, faceX ? 2.6 : 0.14).translate(
              wx,
              base + height - 2.2,
              wz,
            ),
            rand() < 0.7 ? warmWindow : coolWindow,
            0,
          );
        }
      }
    }
  }

  // Chimney: a slowly flashing red light at the top
  for (let i = 0; i < 4; i += 1) {
    const angle = between(-0.6, 0.6) + (i % 2 ? Math.PI : Math.PI * 0.5),
      dist = between(260, 420),
      x = Math.cos(angle) * dist,
      z = Math.sin(angle) * dist,
      height = between(48, 82),
      radius = between(2.2, 3.6);
    if (inRiver(x, radius)) {
      continue;
    }
    bucketAt(x, z).add(
      'concrete_dirty',
      makeTubeGeometry(radius * 0.7, radius, height, 14, false).translate(x, height / 2, z),
      [0.55, 0.5, 0.48],
      flat,
    );
    lamps.add(
      makeBoxGeometry(0.8, 0.8, 0.8).translate(x, height + 0.6, z),
      [4, 0.25, 0.15],
      1.8,
      i * 0.45,
      0.35,
    );
  }

  // A row of transmission towers to the west: a tower with a thin upper part and a thick lower part plus a cross arm
  for (let z = -420; z <= 420; z += 140) {
    const x = -240 + between(-8, 8),
      height = 34;
    const tb = bucketAt(x, z);
    tb.add(
      'steel_dark',
      makeTubeGeometry(0.6, 2.6, height, 4, false).translate(x, height / 2, z),
      [0.5, 0.5, 0.52],
      flat,
    );
    tb.add(
      'steel_dark',
      makeBoxGeometry(1, 0.8, 16).translate(x, height - 4, z),
      [0.5, 0.5, 0.52],
      flat,
    );
    tb.add(
      'steel_dark',
      makeBoxGeometry(1, 0.6, 11).translate(x, height - 9, z),
      [0.5, 0.5, 0.52],
      flat,
    );
  }

  for (const b of buckets) {
    const quadrant = b.build([0, 0, 0], []);
    quadrant.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
      if ((o as Mesh).isMesh) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      }
    });
    root.add(quadrant);
  }
  return root;
};
