/**
 * Bullet impacts: material fracture/deformation classes plus enemy body vs weak-point hits.
 *
 * | Class | Material tags | Effect |
 * | --- | --- | --- |
 * | Brittle mineral | concrete, asphalt, stone, brick (default) | Shallow pit/cracks, chips and dust |
 * | Thin metal | metal, rust, paint (1.6–2 mm corrugation) | Through-hole, paint chip ring, sparks |
 * | Thick metal | gunmetal, hull, steel | Dent with polished floor, more sparks |
 * | Wood | wood, plank, pallet | Tear along grain, splinters |
 * | Fabric | rope, tarp, fabric | Small rip, loose fibers |
 * | Rubber | rubber, tire | Small tear |
 * | Plastic | plastic, polymer | Small hole, chip bits |
 * | Glass | glass | Star crack, forward glass shards |
 * | Water | water, puddle | Splash and jet |
 * | Dirt | dirt, sand, gravel | Dark crater, clods and dust |
 *
 * Debris direction: head-on ejects along surface normal; grazing biases toward bullet ricochet (oblique crater spray follows the round).
 */
import { Frame } from './atlas';
import type { DebrisKind } from './debris';
import type { DecalKind } from './decals';
import { between } from './sample';
import { Mode, emberColor, kelvinHex, type ParticleStore } from './store';

type Vec = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];

export type ImpactClass =
  | 'mineral'
  | 'metalThin'
  | 'metalThick'
  | 'wood'
  | 'fabric'
  | 'soft'
  | 'plastic'
  | 'glass'
  | 'water'
  | 'dirt';

/** Material labels belong to categories (labels can be suffocated, e.g. food pallet, paper blue).*/
export const classify = (surface: string): ImpactClass => {
  const s = surface.toLowerCase(),
    is = (...names: string[]) => names.some((n) => s === n || s.startsWith(`${n}_`));
  if (is('water', 'puddle')) return 'water';
  if (is('glass', 'window')) return 'glass';
  if (is('gunmetal', 'hull', 'steel')) return 'metalThick';
  if (is('metal', 'rust', 'paint', 'container')) return 'metalThin';
  if (is('wood', 'plank', 'pallet')) return 'wood';
  if (is('rope', 'tarp', 'fabric', 'cloth', 'canvas')) return 'fabric';
  if (is('rubber', 'tire', 'tyre')) return 'soft';
  if (is('plastic', 'polymer')) return 'plastic';
  if (is('dirt', 'sand', 'gravel', 'soil', 'mud')) return 'dirt';
  return 'mineral';
};

/**
 * Arc: Plasma approximately 7,000 K. It looks blue and blue. It's a spectrum of nitrogen, oxygen and metal vapour, not in bold; only white blues in bold.
 * Brightness: Physically far above Encouraged range (the channel itself is thousands of times brighter than the spark of 2,000 K), the color map is white enough to take 150 CLD:
 * It'll only fill half the screen with light.
 */
const ARC_K = 7_000;
const ARC_RADIANCE = 150;
/**
 * Broken circuit short-circuit contact breaks: each arc lasts 10-30 ms, 0.3 s re-arguments, flashes.
 * Number of arcs, how many times (s), spacing (s).
 */
const ARC_STRIKES = [3, 6] as const;
const ARC_LIFE = 0.025;
const ARC_GAP = [0.03, 0.09] as const;
/** Flash on metal: Yellow white, 20 ms (as short as the flash of impact) about 1,900 K at the moment the sparks first flew.*/
const SPARK_FLASH_K = 1_900;
const SPARK_FLASH_S = 0.02;

/** Other special effects to be used at Race Point.*/
export interface ImpactDeps {
  glow: ParticleStore;
  rand: () => number;
  sparks: (pos: Vec, normal: Vec, count: number) => void;
  dust: (pos: Vec, normal: Vec, scale: number, rgb: RGB) => void;
  smoke: (
    pos: Vec,
    o: { size: number; life: number; rise: number; rgb: RGB; count: number; alpha: number },
  ) => void;
  splash: (pos: Vec, scale: number, jet: boolean) => void;
  decal: (pos: Vec, normal: Vec, kind: DecalKind, dir: Vec | null) => void;
  debris: (
    kind: DebrisKind,
    pos: Vec,
    toward: Vec,
    o: { count: number; speed: readonly [number, number]; half?: number },
  ) => void;
  /** A flash (point source): Colour (0xRRRGBB), brightness, how far (m), how long (s).*/
  flash: (pos: Vec, color: number, intensity: number, distance: number, duration: number) => void;
}

/** Geometry of an impact: impact at p, surface line n, bullet direction dir, main direction of debris out.*/
interface Hit {
  p: Vec;
  n: Vec;
  dir: Vec;
  out: Vec;
}

/** between a and b by t plugs.*/
const lean = (a: Vec, b: Vec, t: number): Vec => {
  const x = a.x + (b.x - a.x) * t,
    y = a.y + (b.y - a.y) * t,
    z = a.z + (b.z - a.z) * t,
    l = Math.hypot(x, y, z) || 1;
  return { x: x / l, y: y / l, z: z / l };
};

export const createImpacts = (deps: ImpactDeps) => {
  const { rand } = deps,
    pick = (a: number, b: number) => Math.round(between(rand, a, b)),
    arcRGB = emberColor(ARC_K, ARC_K).map((c) => c * ARC_RADIANCE),
    arcHex = kelvinHex(ARC_K),
    sparkHex = kelvinHex(SPARK_FLASH_K),
    // What's not yet up? Location, legal lines, when?
    pending: { p: Vec; n: Vec; at: number }[] = [];
  let time = 0,
    // There's only a few light sources, and there's fire and blast: one at the same time at the same time.
    lightUntil = -1;

  const light = (p: Vec, color: number, intensity: number, distance: number, duration: number) => {
    if (time < lightUntil) return;
    lightUntil = time + duration;
    deps.flash(p, color, intensity, distance, duration);
  };

  /** One arc: three folds from the p. (three bits, each randomly) and blue and white.*/
  const arc = (p: Vec, n: Vec) => {
    const glow = deps.glow,
      f = glow.f;
    for (let bolt = 0; bolt < 3; bolt += 1) {
      let { x, y, z } = p;
      for (let seg = 0; seg < 3; seg += 1) {
        const len = between(rand, 0.03, 0.08),
          dx = n.x * 0.5 + (rand() - 0.5) * 1.6,
          dy = n.y * 0.5 + (rand() - 0.5) * 1.6,
          dz = n.z * 0.5 + (rand() - 0.5) * 1.6,
          l = Math.hypot(dx, dy, dz) || 1,
          ex = x + (dx / l) * len,
          ey = y + (dy / l) * len,
          ez = z + (dz / l) * len,
          i = glow.spawn((x + ex) / 2, (y + ey) / 2, (z + ez) / 2, ARC_LIFE, 0.0025);
        f.nx[i] = ex - x;
        f.ny[i] = ey - y;
        f.nz[i] = ez - z;
        f.r[i] = arcRGB[0]!;
        f.g[i] = arcRGB[1]!;
        f.b[i] = arcRGB[2]!;
        f.fadeIn[i] = 0;
        glow.u.mode[i] = Mode.Segment;
        glow.u.frame[i] = Frame.Line;
        x = ex;
        y = ey;
        z = ez;
      }
    }
  };

  /** Masks: Dark glass pieces, sparks, with a flash of the electrical circuits in it (lighting a light, from the first to the last).*/
  const weak = ({ p, n, out }: Hit) => {
    deps.debris('glass', p, out, { count: 7, speed: [2, 7], half: 0.9 });
    deps.sparks(p, n, 6);
    const at = { x: p.x, y: p.y, z: p.z },
      normal = { x: n.x, y: n.y, z: n.z };
    let t = time;
    for (let k = pick(ARC_STRIKES[0], ARC_STRIKES[1]); k > 0; k -= 1) {
      pending.push({ p: at, n: normal, at: t });
      t += between(rand, ARC_GAP[0], ARC_GAP[1]);
    }
    light(at, arcHex, 3, 2.5, t - time);
  };

  /** Composite shell: Crash out of light fragments and white powder, followed by metal skeletons with sparks.*/
  const body = ({ p, out }: Hit) => {
    deps.debris('composite', p, out, { count: 5, speed: [3, 9], half: 0.8 });
    deps.smoke(p, {
      size: 0.3,
      life: 0.9,
      rise: 0.2,
      rgb: [0.85, 0.85, 0.82],
      count: 2,
      alpha: 0.35,
    });
    deps.sparks(p, out, 3);
  };

  /** The effects of each Servicing material.*/
  const RECIPES: Record<ImpactClass, (h: Hit) => void> = {
    water: ({ p }) => deps.splash(p, 1, true),
    metalThin: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_metal', dir);
      deps.sparks(p, out, pick(10, 16));
      // Declined paint and rust: a small piece of powder
      deps.dust(p, n, 0.25, [0.4, 0.3, 0.25]);
      light(p, sparkHex, 2, 1.5, SPARK_FLASH_S);
    },
    metalThick: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_metal_thick', dir);
      deps.sparks(p, out, pick(14, 22));
      light(p, sparkHex, 3, 2, SPARK_FLASH_S);
    },
    wood: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_wood', dir);
      deps.debris('wood', p, out, { count: pick(4, 7), speed: [3, 9], half: 0.7 });
      // Wood crumbs: light yellow fine powder
      deps.dust(p, n, 0.45, [0.6, 0.5, 0.36]);
    },
    fabric: ({ p, n, dir }) => {
      deps.decal(p, n, 'bullet_fabric', dir);
      deps.dust(p, n, 0.2, [0.5, 0.48, 0.42]);
    },
    soft: ({ p, n, dir }) => {
      deps.decal(p, n, 'bullet_soft', dir);
      deps.dust(p, n, 0.15, [0.12, 0.12, 0.12]);
    },
    plastic: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_soft', dir);
      deps.debris('plastic', p, out, { count: 3, speed: [2, 6] });
    },
    glass: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_glass', dir);
      // (b) Introduce a global strategy for the reduction of the number of weapons in the region;
      deps.debris('glass', p, lean(dir, n, 0.2), { count: 6, speed: [2, 8], half: 0.6 });
      deps.debris('glass', p, out, { count: 3, speed: [1, 4], half: 0.9 });
      deps.dust(p, n, 0.2, [0.8, 0.82, 0.82]);
    },
    dirt: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_dirt', dir);
      deps.debris('dirt', p, lean(n, out, 0.5), { count: 5, speed: [2, 7], half: 0.6 });
      deps.dust(p, n, 1.4, [0.36, 0.29, 0.21]);
    },
    // It's about 0.35-0.45 for weathered concrete.
    mineral: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_concrete', dir);
      deps.debris('concrete', p, out, { count: pick(4, 7), speed: [3, 12], half: 0.8 });
      deps.dust(p, n, 1, [0.45, 0.44, 0.41]);
    },
  };

  return {
    /**
     * One bullet at p (n is the surface line,  Recurrent is the direction Socio-Range.
     * Enemy: It's the enemy who's hit.
     */
    hit(p: Vec, n: Vec, surface: string, dir: Vec, enemy: 'body' | 'weak' | null) {
      const dn = dir.x * n.x + dir.y * n.y + dir.z * n.z,
        // The cosine of the entry angle (right on 1 and close to 0 with a graft); the more the shredding is tilted from the line to the back.
        cosI = Math.min(1, Math.max(0, -dn)),
        bounce = { x: dir.x - 2 * dn * n.x, y: dir.y - 2 * dn * n.y, z: dir.z - 2 * dn * n.z },
        h: Hit = { p, n, dir, out: lean(n, bounce, 1 - cosI) };
      if (enemy === 'weak') weak(h);
      else if (enemy === 'body') body(h);
      else RECIPES[classify(surface)](h);
    },
    /** Propulsion dt seconds, starting the arc (call before the particle layer step, short arc can be drawn).*/
    update(dt: number) {
      time += dt;
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        const a = pending[i]!;
        if (a.at > time) continue;
        arc(a.p, a.n);
        pending.splice(i, 1);
      }
    },
    clear() {
      pending.length = 0;
      lightUntil = -1;
    },
  };
};
