/**
 * Continuous pyrotechnics to keep running until it stops or until time comes.
 *
 * - steam: vents, leaks of water from pipes, white, disobeying up a little bit (as soon as they leave the pipe, mix with cold air, condensate into fog, evaporate);
 * - Smolder: burnt smoke from the wreckage, occasionally falling out of a Mars;
 * - Embers: Mars moving upwards (the carbon particles that are still burning, swir Democratics of hot air and cold soon after burning);
 * - Fire: a fire, with smoke on it, and a light with light and light;
 * - Drip: the roof, the pipe drops down, drops into the ground.
 * The launch is cumulative over time (both with the same frame rate), scale amplification and quantity. At the same time, at the top of the CAP, it's full of the first ones.
 */
import { Frame } from './atlas';
import type { SmokeOptions } from './index';
import { layered } from '../../world/noise';
import {
  Floor,
  G,
  Kind,
  Mode,
  RADIANCE,
  Ramp,
  VISIBLE_K,
  emberColor,
  kelvinHex,
  type ParticleStore,
} from './store';
import { TAU, between } from './sample';

type Vec = { x: number; y: number; z: number };

export type EmitterKind = 'steam' | 'smolder' | 'embers' | 'fire' | 'drip';
export const EMITTER_KINDS: readonly EmitterKind[] = ['steam', 'smolder', 'embers', 'fire', 'drip'];
export const isEmitterKind = (kind: string): kind is EmitterKind =>
  (EMITTER_KINDS as readonly string[]).includes(kind);

/** A borrowed light source (fire): set colour, brightness, Transient, location, return after use.*/
export interface BorrowedLight {
  set(color: number, intensity: number, distance: number, pos: Vec): void;
  release(): void;
}

export interface EmitterDeps {
  smokeStore: ParticleStore;
  glow: ParticleStore;
  rand: () => number;
  smoke: (pos: Vec, o: SmokeOptions, floorY?: number) => void;
  floorBelow: (p: Vec) => number;
  /** One round of gushing.*/
  ripple: (pos: Vec, scale: number) => void;
  /** Leverages a bright light source (no empty 210)*/
  light: () => BorrowedLight | null;
}

/** Get the handle outside: stop and' move.*/
export interface EmitterHandle {
  readonly active: boolean;
  readonly pos: Vec;
  stop(): void;
  setPos(pos: Vec): void;
}

/** At the same time, a few (one smolder for every paste explosion).*/
const CAP = 32;
/**
 * How often each is sent (s, scale 1):
 * - steam: about 1.6 m/s per group out of the tube, which is to be linked to a single unit, and the distance between the two groups cannot exceed the radius of a cluster (approximately 0.15 m): about 0.09 s;
 * - Smolder: Smolder: Smoldered smoke is a thread, 0.35 s is connected (slow rise);
 * - Embers: a small fire breaks out two or three Mars a second;
 * - Fire: approximately 0.07 s a mass at 1 size, when five or six fires are thrown out of each fire mobilization (see puffHz);
 * - Drip: roofs, pipe drops about 1 s a drop.
 */
const EVERY: Record<EmitterKind, number> = {
  steam: 0.09,
  smolder: 0.35,
  embers: 0.4,
  fire: 0.07,
  drip: 1,
};
/** The launch interval is as short as (s): scale will not send thousands of groups within a frame.*/
const MIN_EVERY = 0.005;
/** Fire: Flame temperature (K, wood, oil tank fire measured peaks of approximately 1,100-1400 K), launch rate (flammation thin, carbon black), bottom diameter (m,s 117.*/
const FLAME_K = 1_300;
const FLAME_EMISSIVITY = 0.6;
const FLAME_D = 0.3;
/**
 * Fractional frequency of flames (Hz): The fire of the pond is thrown upwards by f ≈1.5 / √D (Cetegen and Recent 1993 experience of Ahmed).
 * D is the diameter of the fire, m. The bright and dark light of the fire Patterns.
 */
const puffHz = (diameter: number) => 1.5 / Math.sqrt(diameter);
/** Lights of fire: brightness (size Invest 1), longitude (m), bright and dark rise and fall range (±); light in the middle of the flame (about 2 times the base of the flame, take half).*/
const FIRE_LIGHT = { intensity: 6, distance: 7, swing: 0.3 } as const;
/** When the light cannot be borrowed, try again at any time (s) (explosion, fire out).*/
const LIGHT_RETRY = 1;
/**
 * Mars: Keep rectifying about 1,000-12 Immediate K, burning 1-3 s.
 * ( a few millimeters of carbon, tens of milliseconds)
 */
const EMBER_K = [1_000, 1_200] as const;
const EMBER_BURN = [1, 3] as const;

interface Emitter extends EmitterHandle {
  active: boolean;
  kind: EmitterKind;
  pos: Vec;
  age: number;
  ttl: number;
  scale: number;
  due: number;
  floorY: number;
  lamp: BorrowedLight | null;
  retry: number;
  seed: number;
  /** Waterdrops that haven't landed: when did they land (by the page of this launcher) and Accountable.*/
  landing: { at: number; x: number; y: number; z: number }[];
}

export const createEmitters = (deps: EmitterDeps) => {
  const { glow, rand } = deps,
    span = (a: number, b: number) => between(rand, a, b),
    live: Emitter[] = [],
    fireHex = kelvinHex(FLAME_K),
    flame = emberColor(FLAME_K, 2_000).map((c) => c * RADIANCE * FLAME_EMISSIVITY);

  /** A Mars that floats up: it goes up with thermal flow, spins, burns in the dark.*/
  const ember = (p: Vec, s: number) => {
    const f = glow.f,
      burn = span(EMBER_BURN[0], EMBER_BURN[1]),
      t0 = span(EMBER_K[0], EMBER_K[1]),
      i = glow.spawn(p.x + span(-0.08, 0.08) * s, p.y, p.z + span(-0.08, 0.08) * s, burn, 0.005);
    f.vx[i] = span(-0.15, 0.15);
    f.vy[i] = span(0.6, 1.6);
    f.vz[i] = span(-0.15, 0.15);
    // It's very light. It's floating on top of the heat.
    f.fall[i] = -1;
    f.drag[i] = 1.5;
    f.swirl[i] = 1.5;
    f.r[i] = f.g[i] = f.b[i] = RADIANCE;
    f.temp0[i] = t0;
    // The temperature during the burning period remained roughly unchanged: a much longer time constant was taken, and at the end only dropped to above or below VISIBLE K
    f.cool[i] = burn / Math.log((t0 - 300) / (VISIBLE_K - 300));
    f.blur[i] = 1 / 30;
    glow.u.mode[i] = Mode.Streak;
    glow.u.ramp[i] = Ramp.Ember;
    glow.u.frame[i] = Frame.Glow;
  };

  /** A flame: the contours of the smoke, down to the top, smaller, darker.*/
  const lobe = (p: Vec, s: number) => {
    const f = glow.f,
      a = rand() * TAU,
      out = 0.4 * FLAME_D * s * Math.sqrt(rand()),
      i = glow.spawn(
        p.x + Math.cos(a) * out,
        p.y + 0.05,
        p.z + Math.sin(a) * out,
        span(0.3, 0.5),
        0.7 * FLAME_D * s,
      );
    f.size1[i] = 0.25 * FLAME_D * s;
    f.vy[i] = span(0.8, 1.6);
    f.fall[i] = -5;
    f.drag[i] = 2;
    f.swirl[i] = 1;
    const t = span(0.95, 1.08);
    f.r[i] = flame[0]! * t;
    f.g[i] = flame[1]! * t;
    f.b[i] = flame[2]! * t;
    f.rot[i] = rand() * TAU;
    f.spin[i] = span(-3, 3);
    glow.u.frame[i] = Frame.Smoke + Math.floor(rand() * Frame.SmokeVariants);
  };

  /** A drop from the launcher to the ground, the landing time is in a free fall, recording where the painting will be; it will not drop when it is beneath its feet.*/
  const drop = (e: Emitter) => {
    if (e.floorY < -1e3) return;
    const s = deps.smokeStore,
      f = s.f,
      h = Math.max(0.05, e.pos.y - e.floorY),
      fall = Math.sqrt((2 * h) / G),
      i = s.spawn(e.pos.x, e.pos.y, e.pos.z, fall + 0.1, 0.004 * e.scale);
    f.fall[i] = G;
    f.blur[i] = 1 / 30;
    f.r[i] = 0.75;
    f.g[i] = 0.8;
    f.b[i] = 0.82;
    f.a[i] = 0.9;
    f.floorY[i] = e.floorY;
    s.u.mode[i] = Mode.Streak;
    s.u.floor[i] = Floor.Die;
    s.u.kind[i] = Kind.Liquid;
    s.u.frame[i] = Frame.Drop;
    e.landing.push({ at: e.age + fall, x: e.pos.x, y: e.floorY, z: e.pos.z });
  };

  /** Once by type.*/
  const emit = (e: Emitter) => {
    const s = e.scale,
      p = e.pos;
    switch (e.kind) {
      case 'steam':
        deps.smoke(
          { x: p.x, y: p.y, z: p.z },
          {
            size: 0.4 * s,
            life: span(1, 1.6),
            rise: 1,
            rgb: [0.85, 0.86, 0.88],
            count: 1,
            alpha: 0.25,
            vel: { x: span(-0.1, 0.1), y: span(1.2, 2), z: span(-0.1, 0.1) },
          },
          e.floorY,
        );
        return;
      case 'smolder':
        deps.smoke(
          { x: p.x, y: p.y, z: p.z },
          {
            size: 0.45 * s,
            life: span(2.5, 4),
            rise: 0.8,
            rgb: [0.1, 0.095, 0.09],
            count: 1,
            alpha: 0.5,
            vel: { x: 0, y: 0.4, z: 0 },
          },
          e.floorY,
        );
        if (rand() < 0.2) ember(p, s);
        return;
      case 'embers':
        ember(p, s);
        return;
      case 'fire':
        lobe(p, s);
        // The flames carry smoke.
        if (rand() < 0.25)
          deps.smoke(
            { x: p.x, y: p.y + 1.5 * FLAME_D * s, z: p.z },
            {
              size: 0.4 * s,
              life: span(2, 3),
              rise: 1.2,
              rgb: [0.2, 0.19, 0.18],
              count: 1,
              alpha: 0.35,
            },
            e.floorY,
          );
        if (rand() < 0.1) ember({ x: p.x, y: p.y + FLAME_D * s, z: p.z }, s);
        return;
      case 'drip':
        drop(e);
        return;
    }
  };

  const stopAt = (e: Emitter) => {
    e.active = false;
    e.lamp?.release();
    e.lamp = null;
    const k = live.indexOf(e);
    if (k >= 0) live.splice(k, 1);
  };

  /** Light of the fire: the light follows the drum of the flame (the frequency of the drum plus a little smooth noise).*/
  const lightUp = (e: Emitter, dt: number) => {
    if (!e.lamp && (e.retry -= dt) <= 0) {
      e.lamp = deps.light();
      e.retry = LIGHT_RETRY;
    }
    if (!e.lamp) return;
    const hz = puffHz(FLAME_D * e.scale),
      beat = 0.5 * Math.sin(TAU * hz * e.age) + layered(e.age * hz * 1.7, e.seed, 77, 2),
      level = 1 + FIRE_LIGHT.swing * Math.max(-1, Math.min(1, beat));
    e.lamp.set(fireHex, FIRE_LIGHT.intensity * e.scale * level, FIRE_LIGHT.distance * e.scale, {
      x: e.pos.x,
      y: e.pos.y + FLAME_D * e.scale,
      z: e.pos.z,
    });
  };

  return {
    /** At pos open a kind, ttl seconds later, stop Compilation (without giving or not a positive number), scale zoom in size and number (not a positive number).*/
    add(pos: Vec, kind: EmitterKind, ttl = Infinity, scale = 1): EmitterHandle {
      if (live.length >= CAP) stopAt(live[0]!);
      const e: Emitter = {
        active: true,
        kind,
        pos: { x: pos.x, y: pos.y, z: pos.z },
        age: 0,
        ttl: ttl > 0 ? ttl : Infinity,
        scale: scale > 0 && Number.isFinite(scale) ? scale : 1,
        due: 0,
        floorY: deps.floorBelow(pos),
        lamp: null,
        retry: 0,
        seed: Math.floor(rand() * 1e6),
        landing: [],
        stop: () => stopAt(e),
        setPos: (p: Vec) => {
          e.pos.x = p.x;
          e.pos.y = p.y;
          e.pos.z = p.z;
          e.floorY = deps.floorBelow(p);
        },
      };
      live.push(e);
      return e;
    },
    update(dt: number) {
      for (let k = live.length - 1; k >= 0; k -= 1) {
        const e = live[k]!;
        e.age += dt;
        if (e.age > e.ttl) {
          stopAt(e);
          continue;
        }
        // Zoom in with number and size: launch interval divided by scale
        const every = Math.max(MIN_EVERY, EVERY[e.kind] / e.scale);
        while (e.due <= e.age) {
          emit(e);
          e.due += every * span(0.6, 1.4);
        }
        while (e.landing.length > 0 && e.landing[0]!.at <= e.age)
          deps.ripple(e.landing.shift()!, 0.25);
        if (e.kind === 'fire') lightUp(e, dt);
      }
    },
    clear() {
      while (live.length > 0) stopAt(live[live.length - 1]!);
    },
    get count() {
      return live.length;
    },
  };
};
