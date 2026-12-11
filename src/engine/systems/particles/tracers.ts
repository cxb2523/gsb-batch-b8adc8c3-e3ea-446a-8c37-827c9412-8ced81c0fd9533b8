/**
 * Ballistics: Each bullet leaves a waterline and a tracer draws another light.
 *
 * - Bullets fly at real speed (with rifles loaded at approximately 900 m/s), depending on when the warhead leaves;
 * - Radial: a small part of the tracer (salt) at the base of the bullet is burned when it is loaded, orange red. The warhead in one frame has a long section (9000 m/s x the length of the frame), and the warhead has a long section.
 *   This and this is the picture: the same light is spread over this long segment, the brightness of the line is "Flammity x Fire Length / Scanning Length" and the length of the frame is not left blank;
 *   After the sweep, the index went dark, and the eye and camera left a drag, so the trajectory was 50 m and only two or three frames could be seen;
 *   (a) The warhead redraws the overruled flame itself (the original brightness, which is hundreds of times more light than the surface of the sky, and the light of the later period, which makes it as bright as a true trace of light);
 * - Water vapour: the bullet disturbs the wet air, leaves a light white line on Various ballistics, is exposed to light, follows the wind and spreads for a few seconds. Every single one.
 * Which of the flares is determined by the side that shot (magazine, how the chain is loaded) and only the drawings here.
 * Each frame places the line of this frame into the particle layer: the tracer is a single frame of light, and the water vapour is a piece of light that the warhead lays down, slowly dispersing itself.
 */
import { smoothstep } from '../../core/prelude';
import { EMBER_REF_K } from './layer';
import { Frame } from './atlas';
import { Kind, Mode, emberColor, type ParticleStore } from './store';

type Vec = { x: number; y: number; z: number };

export interface TracerOptions {
  /** Whether this STATEMENT is a tracer of light or not; it is not.*/
  tracer?: boolean;
  /** Light the flaming flames in fine multiples (large-calibre artillery shells > 1).*/
  width?: number;
  /** false: No water gas.*/
  trail?: boolean;
}

/** Warhead speed (m/s): 5.56 mm rifles are loaded Multiple metres from 900-990 m/s.*/
const MUZZLE_V = 900;
/** Discretion time constant (s): The residual image of the eye and the drag of the camera are on a scale of one or two frames to one second.*/
const AFTERGLOW = 0.1;
/** The remains remain until e-4 (about 2%) of the original brightness, which is not visible.*/
const AFTERGLOW_SPAN = 4 * AFTERGLOW;
/**
 * The tracer is lit by the gas from the propellant, and it will take a small part to burn when it is loaded.
 * (The special "dark-fire" tracer goes more than 100 metres to light, for night vision devices, not the ordinary tracer in the Magazine rifle.
 */
const IGNITE = [1, 5] as const;
/**
 * Lighting flames: about 2,200 K for salt and about 1 c Average length for red (spectrums 600-680 nm) and approximately 0.3 m for flames from the bottom;
 * The brightness is equal to that of the spark in bold (60 at reference temperature) and the flame launch rate of the tracer is 0.8.
 */
const FLAME_K = 2_200;
const FLAME_RADIANCE = 60 * 0.8;
const FLAME_LEN = 0.3;
const FLAME_R = 0.01;
/** The red of the thorium: Press green and blue on the color in bold.*/
const STRONTIUM = [1, 0.62, 0.45] as const;
/** Images are made in several segments (each brightness is measured by its midpoint).*/
const AFTERGLOW_PIECES = 6;
/** It's less bright than this.*/
const INVISIBLE = 1e-3;
/**
 * Water gas lines: The tails of the flow behind the warhead spread from 1 cm to 8 cm in three seconds; how long each segment (m), how far it begins (the gas of the gun opening first),
 * How far (m), how thick (almost dilution can be seen in reverse light, dark background), what colour (white of water vapour, slightly darker Replaced by pure white dispersors).
 */
const VAPOR = {
  step: 2.5,
  from: 1,
  reach: 30,
  alpha: 0.08,
  life: 0.3,
  r0: 0.01,
  r1: 0.08,
  tint: 0.85,
};
/** The life of a single frame is shorter than any frame, and the next step is taken.*/
const ONE_FRAME = 1e-3;

const CAP = 64;

interface Round {
  from: Vec;
  dir: Vec;
  length: number;
  age: number;
  width: number;
  /** How far has the waterline been laid (m).*/
  laid: number;
  tracer: boolean;
  trail: boolean;
}

export const createTracers = (glow: ParticleStore, haze: ParticleStore) => {
  const pool: Round[] = Array.from({ length: CAP }, () => ({
      from: { x: 0, y: 0, z: 0 },
      dir: { x: 0, y: 0, z: 0 },
      length: 0,
      age: 0,
      width: 1,
      laid: 0,
      tracer: false,
      trail: true,
    })),
    flame = emberColor(FLAME_K, EMBER_REF_K).map((c, k) => c * STRONTIUM[k]! * FLAME_RADIANCE);
  let count = 0;

  /** A segment: from a to b (m) along ballistics.*/
  const segment = (store: ParticleStore, r: Round, a: number, b: number, life: number) => {
    const mid = (a + b) / 2,
      len = b - a,
      f = store.f,
      j = store.spawn(
        r.from.x + r.dir.x * mid,
        r.from.y + r.dir.y * mid,
        r.from.z + r.dir.z * mid,
        life,
        FLAME_R,
      );
    f.nx[j] = r.dir.x * len;
    f.ny[j] = r.dir.y * len;
    f.nz[j] = r.dir.z * len;
    f.fadeIn[j] = 0;
    store.u.mode[j] = Mode.Segment;
    store.u.frame[j] = Frame.Line;
    return j;
  };

  /** Where the warhead passed, it was sprayed with water.*/
  const layVapor = (r: Round, head: number) => {
    const end = Math.min(head, r.length, VAPOR.reach),
      f = haze.f;
    while (r.laid < end) {
      const a = r.laid,
        b = Math.min(a + VAPOR.step, end),
        j = segment(haze, r, a, b, VAPOR.life);
      r.laid = b;
      f.size0[j] = VAPOR.r0;
      f.size1[j] = VAPOR.r1;
      f.thin[j] = 1;
      f.r[j] = f.g[j] = f.b[j] = VAPOR.tint;
      f.a[j] = VAPOR.alpha;
      f.drag[j] = 1;
      haze.u.kind[j] = Kind.Haze;
    }
  };

  /** The tracer burned to several parts at ballistics s(m).*/
  const ignited = (s: number) => smoothstep(IGNITE[0], IGNITE[1], s);

  /** A trace a single frame of light: Love is a multiple of the flame.*/
  const flameSegment = (r: Round, a: number, b: number, level: number) => {
    if (level < INVISIBLE || b <= a) return;
    const f = glow.f,
      j = segment(glow, r, a, b, ONE_FRAME);
    f.size0[j] = f.size1[j] = FLAME_R * r.width;
    f.r[j] = flame[0]! * level;
    f.g[j] = flame[1]! * level;
    f.b[j] = flame[2]! * level;
  };

  /**
   * This is what you're going to draw at this moment: the part of the frame that's been cleaned (the whole part is as bright), the part that's been cleaned earlier (dark by bits),
   * Fire on the warhead if it's still flying. Frame is the length of this frame.
   */
  const drawTracer = (r: Round, frame: number) => {
    const t = r.age,
      head = Math.min(MUZZLE_V * t, r.length),
      sweepFrom = Math.max(0, Math.min(MUZZLE_V * (t - frame), r.length)),
      // The same light spreads over the length of the frame.
      line = (FLAME_LEN / Math.max(MUZZLE_V * frame, FLAME_LEN)) * r.width;
    flameSegment(r, sweepFrom, head, line * ignited((sweepFrom + head) / 2));
    const tail = Math.max(IGNITE[0], MUZZLE_V * (t - frame - AFTERGLOW_SPAN));
    if (sweepFrom > tail) {
      const step = (sweepFrom - tail) / AFTERGLOW_PIECES;
      for (let k = 0; k < AFTERGLOW_PIECES; k += 1) {
        const a = tail + k * step,
          mid = a + step / 2,
          // How long has it been since it was cleaned up?
          since = t - frame - mid / MUZZLE_V;
        flameSegment(r, a, a + step, line * ignited(mid) * Math.exp(-since / AFTERGLOW));
      }
    }
    if (MUZZLE_V * t < r.length)
      flameSegment(r, Math.max(0, head - FLAME_LEN), head, ignited(head) * r.width);
  };

  return {
    /** Hit one: from from to to.*/
    fire(from: Vec, to: Vec, o: TracerOptions = {}) {
      const dx = to.x - from.x,
        dy = to.y - from.y,
        dz = to.z - from.z,
        d = Math.hypot(dx, dy, dz);
      if (!(d > 0.05)) return;
      // Filled with the first punch.
      let i = 0;
      if (count < CAP) i = count++;
      else for (let k = 1; k < count; k += 1) if (pool[k]!.age > pool[i]!.age) i = k;
      const r = pool[i]!;
      r.from.x = from.x;
      r.from.y = from.y;
      r.from.z = from.z;
      r.dir.x = dx / d;
      r.dir.y = dy / d;
      r.dir.z = dz / d;
      r.length = d;
      r.age = 0;
      r.laid = VAPOR.from;
      r.width = Math.max(0.25, o.width ?? 1);
      r.tracer = o.tracer ?? true;
      r.trail = o.trail ?? true;
    },
    /** Propulsion dt seconds to place the line/57/ this frame in two Peoples (the line that Practically lives in one frame is called before the particle layer step).*/
    update(dt: number) {
      // A paused frame (dt 0) is not painted: a single frame is to wait until the next step is taken and folds together
      if (!(dt > 0)) return;
      for (let i = count - 1; i >= 0; i -= 1) {
        const r = pool[i]!;
        r.age += dt;
        if (r.trail) layVapor(r, MUZZLE_V * r.age);
        if (r.tracer) drawTracer(r, dt);
        // The warhead arrives, the remains are faded: a change of position with the last round.
        if (r.age - r.length / MUZZLE_V > AFTERGLOW_SPAN) {
          pool[i] = pool[--count]!;
          pool[count] = r;
        }
      }
    },
    clear() {
      count = 0;
    },
    get count() {
      return count;
    },
  };
};
