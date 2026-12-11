/**
 * The layer of the particle: an example-based grid of diamonds, each frame of which writes the living particles of ParticleStore into case data.
 * - smoke layer (gpu/wgsl/kustom/particle-smoke.wg nomenclature): lighted, Detained, transparent, drawing from a distance to a camera;
 * -Glow layer (particle-glow.wgsl): light yourself, mix it, not sort it.
 * Four clusters per instance: aCenter (location, radius), aDir (long direction or plane line, corner), aTint (colour, transparency),
 * Estimates aMeta (charting, drawing, material, ground height).
 */
import {
  AddEquation,
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
} from '../../three/binds';
import type { Texture } from 'three';
import { ATLAS } from './atlas';
import { Mode, Ramp, mulEmberColorInto, type ParticleStore } from './store';

export type LayerKind = 'smoke' | 'glow';

/** Reference temperature (K) for the brightness of hot particles: This temperature lights the brightness given by r, g, Overall, b, which is warmer, brighter and colder. */
export const EMBER_REF_K = 2_000;
/** Finally, 15% of the life is lost (the time of the fade is determined by each particle, stone.ts' fadein). */
const FADE_OUT = 0.15;
/** (a) The order of the painting: after the other translucent objects (glasses, bullet-holes), the layer of smoke is first painted, the luminous layer of the luminum is last (mixed, unblocked). */
const RENDER_ORDER: Record<LayerKind, number> = { smoke: 15, glow: 21 };

const quad = () => {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
};

const material = (kind: LayerKind, atlas: Texture) => {
  const m = new ShaderMaterial({
    uniforms: {
      uTex: { value: atlas },
      uAtlas: { value: new Vector2(ATLAS.cols, ATLAS.rows) },
      // /66/3: The smoke layer calculates the sun Possibly by shadow at the top; the luminous layer is free of light.
      uShade: { value: kind === 'smoke' ? 1 : 0 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: kind === 'smoke' ? OneMinusSrcAlphaFactor : OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  m.userData['gpuSpec'] = kind === 'smoke' ? 'particleSmoke' : 'particleGlow';
  return m;
};

/** The size, transparency and color of the i particle at the moment (written out: radius, r, g, b, a). */
const look = (store: ParticleStore, i: number, out: Float32Array) => {
  const f = store.f,
    age = f.age[i]!,
    t = age / f.life[i]!,
    // Radius by zigt long (spread: Teachers of square root at any time of a separated radius)
    size = f.size0[i]! + (f.size1[i]! - f.size0[i]!) * Math.sqrt(t),
    // Rare: no change in mass, the amount in the unit area after distribution is NEXT THIN LONG Down
    thin = Math.min(1, (f.size0[i]! / Math.max(size, 1e-4)) ** f.thin[i]!),
    fadeIn = f.fadeIn[i]!,
    ends = (fadeIn > 0 ? Math.min(1, age / fadeIn) : 1) * Math.min(1, (1 - t) / FADE_OUT);
  out[0] = size;
  out[1] = f.r[i]!;
  out[2] = f.g[i]!;
  out[3] = f.b[i]!;
  out[4] = Math.min(1, f.a[i]! * thin * ends);
  if (store.u.ramp[i] === Ramp.Ember) {
    mulEmberColorInto(store.temperature(i), EMBER_REF_K, out, 1);
  }
};

/** (b) The direction and length of the length of RESOLUTIONR: Zoom in Opinions (R) (R) and Zero (R) (R) (R) Objectives (R) */
const streakAxis = (
  store: ParticleStore,
  i: number,
  size: number,
  out: Float32Array,
  o: number,
) => {
  const f = store.f,
    blur = f.blur[i]!,
    speed = Math.hypot(f.vx[i]!, f.vy[i]!, f.vz[i]!),
    len = Math.max(speed * blur, size * 1.5);
  if (speed < 1e-4) {
    out[o] = 0;
    out[o + 1] = len;
    out[o + 2] = 0;
    return;
  }
  out[o] = (f.vx[i]! / speed) * len;
  out[o + 1] = (f.vy[i]! / speed) * len;
  out[o + 2] = (f.vz[i]! / speed) * len;
};

/** Building a layer. Returns grids and writes. */
export const createLayer = (kind: LayerKind, store: ParticleStore, atlas: Texture) => {
  const geo = quad(),
    attrs = (['aCenter', 'aDir', 'aTint', 'aMeta'] as const).map((n) => {
      const a = new InstancedBufferAttribute(new Float32Array(store.cap * 4), 4);
      a.setUsage(DynamicDrawUsage);
      geo.setAttribute(n, a);
      return a;
    }),
    [center, dir, tint, meta] = attrs.map((a) => a.array as Float32Array) as [
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
    ],
    mesh = new Mesh(geo, material(kind, atlas)),
    order = new Uint16Array(store.cap),
    depth = new Float32Array(store.cap),
    scratch = new Float32Array(5);
  mesh.name = `particles-${kind}`;
  mesh.renderOrder = RENDER_ORDER[kind];
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = mesh.receiveShadow = false;
  geo.instanceCount = 0;

  const put = (i: number, slot: number) => {
    const f = store.f,
      u = store.u,
      o = slot * 4;
    look(store, i, scratch);
    center[o] = f.px[i]!;
    center[o + 1] = f.py[i]!;
    center[o + 2] = f.pz[i]!;
    center[o + 3] = scratch[0]!;
    const mode = u.mode[i]!;
    if (mode === Mode.Streak) streakAxis(store, i, scratch[0]!, dir, o);
    else {
      dir[o] = f.nx[i]!;
      dir[o + 1] = f.ny[i]!;
      dir[o + 2] = f.nz[i]!;
    }
    dir[o + 3] = f.rot[i]!;
    tint[o] = scratch[1]!;
    tint[o + 1] = scratch[2]!;
    tint[o + 2] = scratch[3]!;
    tint[o + 3] = scratch[4]!;
    meta[o] = u.frame[i]!;
    // The line is in the colourer and the length of the strip is a drawing method, but the direction and length is the caller. Here.
    meta[o + 1] = mode === Mode.Segment ? Mode.Streak : mode;
    meta[o + 2] = u.kind[i]!;
    meta[o + 3] = f.floorY[i]!;
  };

  /** Write the particles of the moment into the case data. Cam is the camera position (smoke layer presses it from a distance closer). */
  const write = (cam: { x: number; y: number; z: number }) => {
    const n = store.count;
    if (kind === 'smoke') {
      const f = store.f;
      for (let i = 0; i < n; i += 1) {
        order[i] = i;
        depth[i] = (f.px[i]! - cam.x) ** 2 + (f.py[i]! - cam.y) ** 2 + (f.pz[i]! - cam.z) ** 2;
      }
      order.subarray(0, n).sort((a, b) => depth[b]! - depth[a]!);
      for (let s = 0; s < n; s += 1) put(order[s]!, s);
    } else {
      for (let i = 0; i < n; i += 1) put(i, i);
    }
    geo.instanceCount = n;
    mesh.visible = n > 0;
    if (n > 0)
      for (const a of attrs) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * 4);
        a.needsUpdate = true;
      }
  };
  return { mesh, write };
};
