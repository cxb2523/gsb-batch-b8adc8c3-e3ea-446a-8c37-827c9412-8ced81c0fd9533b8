/**
 * Rain: raindrops around the camera, water dripping from the eaves of the houses closest to the camera, splashes from raindrops falling to the ground/sea/roof, and thunder.
 *
 * - The raindrop size is distributed according to Marshall–Palmer distribution, the falling speed is according to the closing speed of Atlas et al., and the length of the raindrop = speed × exposure time (gpu/wgsl/custom/rain-shared.wgsl);
 * - The wind carries slowly undulating gusts. The horizontal displacement is integrated here every frame. The raindrops do not jump when the gust changes;
 * - The same seeds are used for water splashes and raindrops: each water splash is the moment when the painted raindrop falls on the ground, sea surface or roof;
 * - It does not rain indoors (except under the skylight), and there is no painting below the ground or sea surface;
 * - The first thunder occurs 10–25 s at the beginning, and every 30–60 s thereafter (GameEvents.Thunder, sky flash is in render/index.ts, thunder is in systems/audio.ts),
 * Raindrops, drops and splashes followed.
 * The amount of rain (setRain) changes smoothly.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from '../three/binds';
import type { Camera, Texture } from 'three';
import { sunConfig, skyPalette } from '../core/prelude';
import { GameEvents } from '../core/events';

/** An interior range (an item of level.interiorBoxes). */
export interface RainBox {
  min?: { x: number; y?: number; z: number };
  max?: { x: number; y?: number; z: number };
  /** The eaves height of a double-slope roof (the ridge is along x, in the middle of the z direction, the height is max.y); if not, it means a flat roof. */
  eave?: number;
  /** Where does the water drip from: how far away from the wall (out) and how high (y); if not, it drips from the edge of the roof (5 cm from the wall, height of the roof). */
  drip?: { out: number; y: number };
}
interface RainSkylight {
  x: number;
  z: number;
  w: number;
  d?: number;
}
interface RainHost {
  rng?: { fork?: () => () => number };
  quality?: { rain?: number };
  camera?: Camera;
  level?: { interiorBoxes?: ReadonlyArray<RainBox>; skylights?: RainSkylight[] };
  events: { emit: (name: string, payload?: unknown) => void };
}
/** The height map and the range it covers, as well as the water level on the ground at the moment (world/apron-field.ts, shares a uniform with the ground shader), the water splash is brighter in the puddle. */
interface RainGround {
  mask: Texture;
  occ: Texture;
  maskRect: { x0: number; z0: number; w: number; h: number };
  water: { value: Vector4 };
  /** Shoreline x (beyond is the sea), ground height, sea surface height. */
  quayX: number;
  groundY: number;
  seaY: number;
}
type Uniforms = Record<string, { value: unknown }>;

/** Shader's indoor range slots (BOX_SLOTS in rain-shared.wgsl); when there are more houses, pick the ones closest to the camera. */
const RAIN_BOX_SLOTS = 4;
/** Slots for skylights (SKY_SLOTS in rain-shared.wgsl). */
const SKY_SLOTS = 8;
/**
 * Raindrop box following the camera (m): 28 m square horizontally (half-width 14 m: 4.5 mm wide raindrops are about 0.2 pixels away from 14 m and have faded out; water splashes can only be drawn so far);
 * It is 14 m high and the camera is 7 m above and below. It covers the eaves of the shed at the top and covers the sea at the bottom.
 */
const RAIN_BOX = [28, 14, 28] as const;
/** The number of dripping points on the eaves. */
const DRIP_COUNT = 300;
/** The time constant (s) of the rainfall trend towards the target value. */
const RAIN_EASE_S = 4;
/** Rain intensity (mm/h) is replaced by the shader's rainfall amount (0–1 corresponds to 1–40 mm/h, MAX_RATE of rain-shared.wgsl). */
const rainLevelOf = (mmPerHour: number) => (mmPerHour - 1) / 39;
/** Rain at the beginning: 25 mm/h, short-term heavy rain (it rains heavily at the beginning of the game). */
const START_LEVEL = rainLevelOf(25);
/** Normal wind (m/s, world x,z): blowing from southeast to northwest, about 2.6 m/s (Beaufort 2, light breeze). */
const WIND = [-2.4, 1.0] as const;
/** The time of the rain wraps around once every 600 s: if the time keeps rising, the accuracy of f32 will not be enough, and the rain will move moment by moment; when it wraps around, all the raindrops will change positions, and they will not be visible in the rain. */
const TIME_WRAP = 600;

const rainPick = [-1, -1, -1, -1];
const rainPickDist = [0, 0, 0, 0];
/** The indexes of the 4 indoor ranges closest to (x, z), the closest ones are in front (the distance the camera stands inside is 0), and the slots with less than 4 slots are −1. The returned array will be overwritten by the next call. */
export const nearestRainBoxes = (
  boxes: ReadonlyArray<RainBox>,
  x: number,
  z: number,
): readonly number[] => {
  rainPick.fill(-1);
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (!box?.min || !box.max) continue;
    const dx = Math.max(box.min.x - x, 0, x - box.max.x),
      dz = Math.max(box.min.z - z, 0, z - box.max.z),
      d = dx * dx + dz * dz;
    let slot = RAIN_BOX_SLOTS;
    while (slot > 0 && ((rainPick[slot - 1] ?? -1) < 0 || d < (rainPickDist[slot - 1] ?? 0))) {
      slot -= 1;
    }
    if (slot >= RAIN_BOX_SLOTS) continue;
    for (let j = RAIN_BOX_SLOTS - 1; j > slot; j -= 1) {
      rainPick[j] = rainPick[j - 1] ?? -1;
      rainPickDist[j] = rainPickDist[j - 1] ?? 0;
    }
    rainPick[slot] = i;
    rainPickDist[slot] = d;
  }
  return rainPick;
};

/** count Groups 0–1 of random numbers (4 per group) to seed each instance. */
const randomSeeds = (count: number, rand: () => number) => {
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = rand();
  return new InstancedBufferAttribute(seeds, 4);
};

/** Draw multiple instances of a quadrilateral (x −0.5..0.5, y 0..1) by seeds. */
const seededQuads = (seeds: InstancedBufferAttribute) => {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3),
  );
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('aSeed', seeds);
  geo.instanceCount = seeds.count;
  geo.boundingSphere = new Sphere(new Vector3(), 1e5);
  return geo;
};

/** A layer that is additive blending, does not write depth, and does not add shadows. renderOrder: Water splashes are drawn first, dripping water and raindrops are drawn later (all additive mixing, the order is only consistent for each frame). */
const rainLayer = (
  geo: InstancedBufferGeometry,
  uniforms: Uniforms,
  spec: string,
  order: number,
) => {
  const mat = new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      fog: false,
    }),
    mesh = new Mesh(geo, mat);
  mat.userData['gpuSpec'] = spec;
  mesh.name = spec;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = mesh.receiveShadow = false;
  return mesh;
};

/**
 * A lightning flash: A cloud-to-ground flash usually has 2-4 return strikes, separated by dozens to more than a hundred milliseconds. Each time it lights up and dims quickly (the human eye sees an afterglow of about 60 ms).
 * Returns the brightness of rain t seconds after thunder.
 */
const lightning = (rand: () => number, power: number) => {
  const strokes: number[] = [0];
  const n = 2 + Math.floor(rand() * 3);
  for (let i = 1; i < n; i += 1) strokes.push(strokes[i - 1]! + 0.05 + rand() * 0.1);
  return (t: number) =>
    strokes.reduce(
      (sum, at, i) => (t < at ? sum : sum + power * 0.8 ** i * Math.exp(-(t - at) / 0.06)),
      0,
    ) * 0.5;
};

/** Gust: The multiple and deflection (radical degree) of the normal wind, several sinusoids with unequal ratios are stacked up, fluctuate every few seconds to tens of seconds, and the peak value is about 1.4 times the normal wind. */
const gust = (t: number) => ({
  scale:
    1 +
    0.22 * Math.sin(t * 0.23) +
    0.12 * Math.sin(t * 0.71 + 1.3) +
    0.06 * Math.sin(t * 1.9 + 0.4),
  turn: 0.18 * Math.sin(t * 0.13 + 2.1) + 0.06 * Math.sin(t * 0.57),
});

/** The uniforms shared by the three layers and their respective grids. */
const buildRain = (ground: RainGround, density: number, rand: () => number) => {
  const shared = {
      uTime: { value: 0 },
      uRain: { value: START_LEVEL },
      uFlash: { value: 0 },
      uBoxMin: { value: Array.from({ length: RAIN_BOX_SLOTS }, () => new Vector4()) },
      uBoxMax: { value: Array.from({ length: RAIN_BOX_SLOTS }, () => new Vector4()) },
      uSunDir: { value: sunConfig.dir.clone() },
      // The forward scatter at g 0.87 is sharp: only one-twentieth of the peak value at 20° from the Sun. Multiply by 2.4 to make the raindrops at 20° shine white in the backlight.
      // The few lines facing the sun are overexposed into bright lines (determined against the screenshot)
      uSunCol: { value: sunConfig.color.clone().multiplyScalar(2.4) },
      // The raindrops also reflect the entire sky: taking 30% of the fog color, the raindrops and water splashes can be seen in the dark when the backlight is used (determined against the screenshot)
      uAmb: { value: skyPalette.fog.clone().multiplyScalar(0.3) },
      uGround: { value: new Vector3(ground.quayX, ground.groundY, ground.seaY) },
      uWind: { value: new Vector3(WIND[0], 0, WIND[1]) },
      uDrift: { value: new Vector2() },
      uBox: { value: new Vector3(...RAIN_BOX) },
    },
    sky = Array.from({ length: SKY_SLOTS }, () => new Vector4(0, 0, -1, -1)),
    drip = Array.from({ length: RAIN_BOX_SLOTS }, () => new Vector4()),
    { x0, z0, w, h } = ground.maskRect,
    maskRect = { value: new Vector4(x0, z0, 1 / w, 1 / h) },
    // Raindrops and waterdrops share the same seed: the same subscript is the same raindrop
    drops = randomSeeds(Math.round(9e3 * density), rand),
    streaks = rainLayer(
      seededQuads(drops),
      { ...shared, uSky: { value: sky }, uMaskRect: maskRect, uOcc: { value: ground.occ } },
      'rain',
      900,
    ),
    drips = rainLayer(
      seededQuads(randomSeeds(DRIP_COUNT, rand)),
      { ...shared, uDrip: { value: drip } },
      'rainDrip',
      895,
    ),
    splash = rainLayer(
      seededQuads(drops),
      {
        ...shared,
        uMask: { value: ground.mask },
        uOcc: { value: ground.occ },
        uMaskRect: maskRect,
        uWater: ground.water,
      },
      'rainSplash',
      890,
    );
  return { shared, sky, drip, streaks, drips, splash };
};

/** Write the indoor range, dripping points and skylights of the houses closest to the camera into uniform. */
const syncInteriors = (
  ctx: RainHost,
  u: { boxMin: Vector4[]; boxMax: Vector4[]; drip: Vector4[]; sky: Vector4[] },
) => {
  const boxes = ctx.level?.interiorBoxes ?? [],
    cam = ctx.camera?.position,
    picked = nearestRainBoxes(boxes, cam?.x ?? 0, cam?.z ?? 0);
  for (let i = 0; i < RAIN_BOX_SLOTS; i += 1) {
    const box = boxes[picked[i] ?? -1];
    if (box?.min && box.max) {
      const top = box.max.y ?? 0;
      u.boxMin[i]!.set(box.min.x, box.min.y ?? 0, box.min.z, box.eave ?? 0);
      u.boxMax[i]!.set(box.max.x, top, box.max.z, 0);
      u.drip[i]!.set(box.drip?.out ?? 0.05, box.drip?.y ?? box.eave ?? top, 0, 0);
    } else {
      u.boxMin[i]!.set(0, 0, 0, 0);
      u.boxMax[i]!.set(0, 0, 0, 0);
    }
  }
  const skylights = ctx.level?.skylights ?? [];
  for (let i = 0; i < SKY_SLOTS; i += 1) {
    const s = skylights[i];
    if (s && s.w > 0) u.sky[i]!.set(s.x, s.z, s.w / 2, (s.d || s.w) / 2);
    else u.sky[i]!.set(0, 0, -1, -1);
  }
};

/** Jianyu. Three grids of streaks, drips, and splash are added to the scene; update is adjusted every frame. */
export const createRain = (ctx: RainHost, ground: RainGround) => {
  const rand = ctx.rng?.fork ? ctx.rng.fork() : Math.random,
    // Raindrop density given by image quality (boot.ts multiplied by weather, 0–1.6)
    density = Math.min(1.6, Math.max(0, ctx.quality?.rain ?? 1)),
    { shared, sky, drip, streaks, drips, splash } = buildRain(ground, density, rand),
    boxMin = shared.uBoxMin.value,
    boxMax = shared.uBoxMax.value;
  let level = START_LEVEL,
    target = START_LEVEL,
    time = 0,
    driftX = 0,
    driftZ = 0,
    thunderIn = 10 + rand() * 15,
    flashT = 99,
    flash = (_t: number) => 0;

  const blowWind = (dt: number) => {
    const { scale, turn } = gust(time),
      c = Math.cos(turn),
      s = Math.sin(turn),
      wx = (WIND[0] * c - WIND[1] * s) * scale,
      wz = (WIND[0] * s + WIND[1] * c) * scale;
    shared.uWind.value.set(wx, 0, wz);
    // The shader takes the period according to the box size, and takes the modulus without changing the picture, so as to prevent the displacement from accumulating and losing accuracy.
    driftX = (driftX + wx * dt) % RAIN_BOX[0];
    driftZ = (driftZ + wz * dt) % RAIN_BOX[2];
    shared.uDrift.value.set(driftX, driftZ);
  };
  const thunder = (dt: number) => {
    thunderIn -= dt;
    flashT += dt;
    if (thunderIn <= 0) {
      thunderIn = 30 + rand() * 30;
      // There are more thunders far away and less thunders near.
      const power = 0.25 + 0.75 * rand() ** 2;
      flash = lightning(rand, power);
      flashT = 0;
      ctx.events.emit(GameEvents.Thunder, { intensity: power });
    }
    shared.uFlash.value = flash(flashT) * level;
  };

  return {
    streaks,
    drips,
    splash,
    /** Rainfall target (0–1), the current rainfall passes smoothly according to the time constant of RAIN_EASE_S. */
    setRain(value: number): void {
      target = Math.min(1, Math.max(0, value));
    },
    get rainLevel() {
      return level;
    },
    update(dt: number): void {
      time += dt;
      level += (target - level) * Math.min(1, dt / RAIN_EASE_S);
      shared.uTime.value = time % TIME_WRAP;
      shared.uRain.value = level;
      streaks.visible = drips.visible = splash.visible = level > 0.01;
      syncInteriors(ctx, { boxMin, boxMax, drip, sky });
      blowWind(dt);
      thunder(dt);
    },
  };
};
