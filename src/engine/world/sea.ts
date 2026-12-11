/**
 * Sea surface: grid, uniform shader, sea surface height (the response boat rises and falls), and the section of wall extending to both ends of the dock wall.
 * The waves themselves are in world/sea-waves.ts and the shaders are in gpu/wgsl/water/sea.wgsl.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Sphere,
  Vector3,
  Vector4,
} from '../three/binds';
import type { Texture } from 'three';
import { skyPalette } from '../core/prelude';
import type { GameContext } from '../context';
import { PropBuilder, box, pose } from '../props/kit';
import { SKYLINE } from './harbour-skyline';
import { SHIP, WATERLINE, halfBreadth, sternU, stemU } from './cargo-ship-kit';
import {
  GATE,
  GRID,
  WAVE_SLOTS,
  WIND_DIR,
  WIND_SPEED,
  buildWaves,
  surfaceAt,
  type Wave,
} from './sea-waves';

/** The quay wall is along half the length of z (the section beyond world/quay.ts is connected by the wall here); the shader only draws the foam against the quay wall in this section. */
const WALL_HALF = 160;

/** A coordinate that becomes increasingly sparse from a to b (GRID of world/sea-waves.ts). */
const gradedAxis = (a: number, b: number, g: { first: number; grow: number; cap: number }) => {
  const out = [a],
    sign = Math.sign(b - a);
  let at = a,
    step = g.first;
  while ((b - at) * sign > 1e-3) {
    at = sign > 0 ? Math.min(b, at + step) : Math.max(b, at - step);
    out.push(at);
    step = Math.min(g.cap, step * g.grow);
  }
  return out;
};

/**
 * Sea surface grid: x goes from the coastline to the sea and to the land, z goes from the middle of the site to both sides, the farther away the grid is, the larger the grid is; all four directions are paved to the far clipping surface,
 * The visible sea beyond the land is covered (the part under the land is blocked by the land).
 */
const seaGeometry = (quayX: number, seaY: number) => {
  const xs = [
      ...gradedAxis(quayX - 0.1, -880, GRID.land).toReversed(),
      ...gradedAxis(quayX - 0.1, quayX + 880, GRID.sea).slice(1),
    ],
    zHalf = gradedAxis(0, 880, GRID.z),
    zs = [
      ...zHalf
        .slice(1)
        .map((z) => -z)
        .toReversed(),
      ...zHalf,
    ],
    pos = new Float32Array(xs.length * zs.length * 3),
    index: number[] = [];
  zs.forEach((z, r) => xs.forEach((x, c) => pos.set([x, seaY, z], (r * xs.length + c) * 3)));
  for (let r = 0; r < zs.length - 1; r += 1)
    for (let c = 0; c < xs.length - 1; c += 1) {
      const a = r * xs.length + c,
        b = a + xs.length;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setIndex(index);
  geo.boundingSphere = new Sphere(new Vector3(quayX, seaY, 0), 1_300);
  return geo;
};

/** Half-width of the freighter's waterline: 16 stations along the length of the ship (stern to bow) against which the shader draws the foam along the ship's side (hullDistance of sea.wgsl). */
const hullStations = () => {
  const u0 = sternU(WATERLINE),
    u1 = stemU(WATERLINE),
    widths = Array.from({ length: 16 }, (_, i) =>
      halfBreadth(u0 + ((u1 - u0) * i) / 15, WATERLINE),
    );
  return {
    // (center line x, stern z, bow z, whether there is a ship or not)
    line: new Vector4(SHIP.x, SHIP.sternZ + u0, SHIP.sternZ + u1, 1),
    widths: [0, 4, 8, 12].map(
      (i) => new Vector4(widths[i], widths[i + 1], widths[i + 2], widths[i + 3]),
    ),
  };
};

/**
 * The section of wall that extends to both ends of the quay wall (the section of the quay wall itself is in world/quay.ts, which is a little ahead of this section and covers this section):
 * On the concrete wall, there is a dark green line with algae in the intertidal zone, and then there is a water mark above.
 */
const quayWall = (ctx: GameContext, quayX: number, seaY: number) => {
  const b = new PropBuilder(ctx, 7_311),
    face = quayX - 0.12,
    wall = (y0: number, y1: number, rgb: [number, number, number], depth: number) =>
      b.add(
        'concrete_dirty',
        pose(box(depth, y1 - y0, 2 * WALL_HALF, 1), { p: [face - depth / 2, (y0 + y1) / 2, 0] }),
        rgb,
        { ground: 0 },
      );
  wall(seaY - 3, 0.02, [0.55, 0.55, 0.53], 0.6);
  // Intertidal zone: 0.5 m above and below the sea surface are covered with algae, and the upper 0.9 m are water marks wetted by waves (both slightly protrude from the wall to avoid fighting with the wall)
  wall(seaY - 0.5, seaY + 0.5, [0.16, 0.2, 0.13], 0.62);
  wall(seaY + 0.5, seaY + 1.4, [0.32, 0.33, 0.31], 0.615);
  const mesh = b.build([1, 4, 2 * WALL_HALF], []);
  mesh.name = 'quaySkirt';
  mesh.castShadow = false;
  return mesh;
};

/**
 * Several layers of detailed textures on the sea surface (sea.wgsl is used in order): a rotation angle for each layer, how many meters per piece (one piece of texture = several wavelengths / several groups of foam), and how to float.
 * The drift offset is advanced on the CPU every frame, and the decimal part is passed to the shader (uScroll), no matter how long the time is, it will not jump.
 * - Fine ripples: capillary gravity waves with a wavelength of about 0.4 m, a texture with about 8 wavelengths, and the phase velocity of this wavelength is √(gλ/2π) moving down the wind;
 * - Coarse ripples: wavelength about 1.5 m, same as above, turned 37° and staggered with fine ripples;
 * - Wind patterns: The light and dark gusts swept across the water surface (cat's claw wind), a piece of about 60 m, following the wind, about 60% of the wind speed;
 * - Two layers of foam: foam clusters 2 m and 8 m, drifting with the surface flow, which is about 3% of the wind speed.
 */
const LAYERS = (() => {
  const phase = (lambda: number) => Math.sqrt((9.81 * lambda) / (2 * Math.PI));
  return [
    { turn: 0, tile: 3.2, speed: phase(0.4) },
    { turn: 37, tile: 12, speed: phase(1.5) },
    { turn: 0, tile: 60, speed: 0.6 * WIND_SPEED },
    { turn: 0, tile: 2, speed: 0.03 * WIND_SPEED },
    { turn: 0, tile: 8, speed: 0.03 * WIND_SPEED },
  ] as const;
})();

interface SeaTextures {
  detail: Texture;
  detailN: Texture;
  /** Black map used when reflection map is not yet available. */
  black: Texture;
}

/** Uniform of sea surface material (sea specification in gpu/water-specs.ts). */
const seaUniforms = (
  waves: readonly Wave[],
  terrain: { quayX: number; seaY: number },
  textures: SeaTextures,
  opts: { swell: boolean; ship: boolean },
) => {
  const hull = hullStations(),
    { x, gap } = SKYLINE.breakwater;
  return {
    uWaveA: {
      value: Array.from({ length: WAVE_SLOTS }, (_, i) => {
        const w = waves[i];
        return w ? new Vector4(w.dir[0], w.dir[1], w.amp, w.k) : new Vector4();
      }),
    },
    uWaveB: {
      value: Array.from(
        { length: WAVE_SLOTS },
        (_, i) => new Vector4(0, 0, waves[i]?.q ?? 0, waves[i]?.group ?? 0),
      ),
    },
    uSwell: { value: opts.swell ? 1 : 0 },
    // x of the breakwater, z at both ends of the gate, the length of attenuation of the penetrating waves into the harbor; other constants of the penetrating waves of the gate (GATE of world/sea-waves.ts)
    uBreakwater: { value: new Vector4(x, gap[0], gap[1], GATE.decay) },
    uGate: { value: new Vector4(GATE.edge, GATE.soft, GATE.shadow, GATE.lit) },
    // Grid (GRID of world/sea-waves.ts): seaside first grid, growth, upper limit, landside first grid; landside growth, upper limit, z first grid, z growth
    uGrid: {
      value: [
        new Vector4(GRID.sea.first, GRID.sea.grow - 1, GRID.sea.cap, GRID.land.first),
        new Vector4(GRID.land.grow - 1, GRID.land.cap, GRID.z.first, GRID.z.grow - 1),
      ],
    },
    // Shoreline x, sea surface height (reflective surface), half length of shore wall along z
    uLevel: { value: new Vector4(terrain.quayX, terrain.seaY, WALL_HALF, 0) },
    uHull: { value: opts.ship ? hull.line : new Vector4() },
    uHullW: { value: hull.widths },
    // The scaling of the five layers of detail map (1/how many meters per piece), the rotation of coarse ripples (cos, sin); the drift offset of each layer at this moment (updated every frame)
    uLayers: {
      value: [
        new Vector4(...LAYERS.slice(0, 4).map((l) => 1 / l.tile)),
        new Vector4(
          1 / LAYERS[4].tile,
          Math.cos((LAYERS[1].turn * Math.PI) / 180),
          Math.sin((LAYERS[1].turn * Math.PI) / 180),
          0,
        ),
      ],
    },
    uScroll: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uRain: { value: 0 },
    uHorizon: { value: skyPalette.horizon.clone() },
    uHorizonAway: { value: skyPalette.horizonAway.clone() },
    uDetail: { value: textures.detail },
    uDetailN: { value: textures.detailN },
    uReflOn: { value: 0 },
    uReflLod: { value: 0 },
    uReflMatrix: { value: new Matrix4() },
    uRefl: { value: textures.black as Texture | null },
  };
};

/** The uv offset of the i-th layer detail map at time seconds (only the decimal part is left). */
const scrollOf = (i: number, time: number): [number, number] => {
  const l = LAYERS[i]!,
    a = (l.turn * Math.PI) / 180,
    // The texture coordinates have been rotated by turn degrees, and the wind direction must also be rotated into the same coordinates.
    dx = WIND_DIR[0] * Math.cos(a) + WIND_DIR[1] * Math.sin(a),
    dz = -WIND_DIR[0] * Math.sin(a) + WIND_DIR[1] * Math.cos(a),
    d = (l.speed * time) / l.tile,
    frac = (v: number) => v - Math.floor(v);
  return [frac(-dx * d), frac(-dz * d)];
};

/** Build sea surface. update(dt) advances the wave every frame; heightAt is the sea surface height at a certain point at this moment. */
export const buildSea = (
  ctx: GameContext,
  terrain: { quayX: number; seaY: number },
  textures: SeaTextures,
  opts: { swell: boolean; ship: boolean },
) => {
  const waves = buildWaves(opts.swell),
    uniforms = seaUniforms(waves, terrain, textures, opts),
    material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0 });
  material.name = 'sea';
  material.userData['gpuSpec'] = 'sea';
  material.userData['shaderUniforms'] = uniforms;
  const mesh = new Mesh(seaGeometry(terrain.quayX, terrain.seaY), material);
  mesh.name = 'sea';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  const surface = { swell: opts.swell, quayX: terrain.quayX },
    scroll = uniforms.uScroll.value;
  let time = 0;
  return {
    mesh,
    skirt: quayWall(ctx, terrain.quayX, terrain.seaY),
    uniforms,
    update(dt: number, rain: number): void {
      time += dt;
      // The phase of the wave and the drift of the texture are all advanced and modulated here. The shader only takes the phase of 0-2π and the offset of 0-1
      waves.forEach((w, i) => {
        uniforms.uWaveB.value[i]!.x = (w.phase - w.omega * time) % (2 * Math.PI);
      });
      const at = LAYERS.map((_, i) => scrollOf(i, time));
      scroll[0]!.set(at[0]![0], at[0]![1], at[1]![0], at[1]![1]);
      scroll[1]!.set(at[2]![0], at[2]![1], at[3]![0], at[3]![1]);
      scroll[2]!.set(at[4]![0], at[4]![1], 0, 0);
      uniforms.uRain.value = rain;
    },
    heightAt: (x: number, z: number) => terrain.seaY + surfaceAt(waves, x, z, time, surface)[1],
  };
};
