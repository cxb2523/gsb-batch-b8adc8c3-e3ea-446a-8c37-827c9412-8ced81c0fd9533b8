/**
 * Level building helper (Stage): levels, districts, and buildings place content here.
 *
 * - Static geometry (walls, floors, props) parents to staticRoot and is cell-merged at level finalize; animated content uses dynRoot.
 * - place: builds via ctx.props, positions it, and registers colliders in world space for physics.
 * - box / slab: plain blocks without vertex wear (walls, slabs, markings); col is collision-only boxes.
 * - stack, stairs, and catwalk place container stacks, stairs, and catwalks; walkable tops register as steel in metalRects for footstep audio.
 * - fenceRun places chain-link fencing along a straight segment.
 */
import type { Material, Object3D } from '../three/binds';
import { Group, Mesh, Object3D as Node, Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { asModule, matsOf, propSpec, type PropOpts } from '../props/runtime';
import { bevelBox, box as boxGeo } from '../props/kit';
import { CONTAINER_SILL } from '../props/structures/containers';

/** One collider box (prop-local coordinates). */
interface LocalBox {
  min: number[];
  max: number[];
  surface?: string;
}

/** Placement flags: dynamic parents to dynRoot; noCol skips collider registration; colOpts pass through to physics (e.g. playerOnly). */
export interface PlaceFlags {
  dynamic?: boolean;
  noCol?: boolean;
  colOpts?: object;
}

/** Block options: bevel width; cast / recv shadow cast/receive (default on); parent attaches under another node. */
export interface BlockOpts {
  bevel?: number;
  cast?: boolean;
  recv?: boolean;
  parent?: Object3D;
}

/** One layer in a container stack: size (20 / 40 / 'hc'), color, options (flip, reefer genset, dx / dz offset). */
export type StackItem = [string | number, string, PropOpts?];

/** Props with no colliders (cones, small jerry cans kicked by other systems). */
const NO_COLLIDE = new Set(['traffic_cone', 'jerry_can']);
/** Thin ground-hugging colliders are skipped so the player walks over them (pallets, floor plates): top ≤ WALK_TOP, thickness ≤ WALK_THICK. */
const WALK_TOP = 0.2;
const WALK_THICK = 0.16;
/** Position and stack level → positive integer hash used as the prop seed. */
const hashSeed = (x: number, z: number, level: number): number => {
  let h = Math.imul(Math.round(x * 100), 0x27d4eb2d) ^ Math.imul(Math.round(z * 100), 0x165667b1);
  h = Math.imul(h ^ (h >>> 15) ^ (level + 1), 0x85ebca6b);
  return (((h ^ (h >>> 13)) >>> 0) % 99_991) + 1;
};
const CONTAINER: Record<string, string> = {
  '20': 'container20',
  '40': 'container40',
  hc: 'container40hc',
};
/** Reefer genset depth (reefer_unit x in the physics size table). */
const REEFER = propSpec('reefer_unit');

export const createStage = (ctx: GameContext) => {
  const staticRoot = new Group(),
    dynRoot = new Group(),
    metalRects: [number, number, number, number][] = [],
    updaters: ((dt: number) => void)[] = [],
    placed: { name: string; x: number; y: number; z: number; yaw: number }[] = [],
    // Level randomness uses this run's RNG fork (same seed → same placement)
    rand: () => number = ctx.rng?.fork ? ctx.rng.fork() : Math.random,
    mats = matsOf(ctx);
  staticRoot.name = 'level-static';
  dynRoot.name = 'level-dynamic';

  const M = (name: string, extra?: object): Material =>
      extra ? mats.get(name, extra) : mats.get(name),
    // Interior materials: no skylight or rain wetting
    MI = (name: string, extra?: object): Material => mats.get(name, { interior: true, ...extra }),
    matOf = (m: Material | string) => (typeof m === 'string' ? M(m) : m);

  const addBox = (min: number[] | Vector3, max: number[] | Vector3, opts: object) => {
    const fn = asModule(ctx.physics)['addBox'];
    if (typeof fn === 'function') {
      (fn as (a: unknown, b: unknown, o: object) => void)(min, max, opts);
    }
  };

  /** Box centred at (x, y, z), size sx × sy × sz. */
  const box = (
    mat: Material | string,
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    opts: BlockOpts = {},
  ): Mesh => {
    // No segmentation: no vertex wear on these blocks, UVs tiled per metre
    const geo = opts.bevel ? bevelBox(sx, sy, sz, opts.bevel) : boxGeo(sx, sy, sz, Infinity),
      mesh = new Mesh(geo, matOf(mat));
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = opts.recv !== false;
    mesh.position.set(x, y, z);
    (opts.parent ?? staticRoot).add(mesh);
    return mesh;
  };

  /** Box from opposite corners (x0, y0, z0) and (x1, y1, z1); order does not matter. */
  const slab = (
    mat: Material | string,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    opts: BlockOpts = {},
  ): Mesh =>
    box(
      mat,
      Math.abs(x1 - x0),
      Math.abs(y1 - y0),
      Math.abs(z1 - z0),
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (z0 + z1) / 2,
      opts,
    );

  /** Collision-only box from two corners; surface is used for footsteps and bullet impacts. */
  const col = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    surface = 'concrete',
    opts: object = {},
  ): void => {
    addBox(
      [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
      [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
      { surface, ...opts },
    );
  };

  /**
   * Transform prop colliders to world space. Physics only has axis-aligned boxes, so a long box at a yaw
   * is sliced along its long edge into near-square segments; each segment uses the rotated AABB tightened
   * by skew (30% at 45°) so segments meet without gaps.
   */
  const v = new Vector3(),
    corner = new Vector3();
  const collide = (obj: Object3D, yaw: number, flags: PlaceFlags) => {
    const boxes = (obj.userData['colliders'] ?? []) as LocalBox[],
      c = Math.abs(Math.cos(yaw)),
      s = Math.abs(Math.sin(yaw)),
      square = Math.min(c, s) < 0.02;
    for (const b of boxes) {
      const lo = new Vector3(b.min[0], b.min[1], b.min[2]),
        hi = new Vector3(b.max[0], b.max[1], b.max[2]),
        opts = { surface: b.surface ?? 'metal', ...flags.colOpts };
      // World-space vertical extent (yaw only; placement height applied)
      const bottom = obj.position.y + lo.y,
        top = obj.position.y + hi.y;
      if (top <= WALK_TOP && top - bottom <= WALK_THICK) {
        continue;
      }
      if (square) {
        const min = new Vector3(Infinity, bottom, Infinity),
          max = new Vector3(-Infinity, top, -Infinity);
        for (const x of [lo.x, hi.x]) {
          for (const z of [lo.z, hi.z]) {
            corner.set(x, 0, z).applyMatrix4(obj.matrixWorld);
            min.x = Math.min(min.x, corner.x);
            min.z = Math.min(min.z, corner.z);
            max.x = Math.max(max.x, corner.x);
            max.z = Math.max(max.z, corner.z);
          }
        }
        addBox(min, max, opts);
        continue;
      }
      const sx = hi.x - lo.x,
        sz = hi.z - lo.z,
        longX = sx >= sz,
        short = Math.max(0.2, Math.min(sx, sz)),
        n = Math.min(12, Math.max(1, Math.ceil(Math.max(sx, sz) / short))),
        piece = (longX ? sx : sz) / n,
        // Half-extent after yaw; tighter when more diagonal (30% at 45° to cover most of the segment)
        a = (longX ? piece : sx) / 2,
        d = (longX ? sz : piece) / 2,
        shrink = 1 - (0.3 * Math.min(c, s)) / Math.max(c, s),
        hx = (a * c + d * s) * shrink,
        hz = (a * s + d * c) * shrink;
      for (let k = 0; k < n; k += 1) {
        const t = (k + 0.5) / n;
        v.set(
          longX ? lo.x + sx * t : (lo.x + hi.x) / 2,
          0,
          longX ? (lo.z + hi.z) / 2 : lo.z + sz * t,
        ).applyMatrix4(obj.matrixWorld);
        addBox(new Vector3(v.x - hx, bottom, v.z - hz), new Vector3(v.x + hx, top, v.z + hz), opts);
      }
    }
  };

  /** Place a prop at (x, y, z) with yaw about y; returns the built object. */
  const place = (
    name: string,
    x: number,
    z: number,
    yaw = 0,
    opts: PropOpts = {},
    y = 0,
    flags: PlaceFlags = {},
  ): Object3D => {
    const build = ctx.props?.['build'],
      made =
        typeof build === 'function'
          ? (build as (n: string, o: PropOpts) => unknown)(name, opts)
          : null,
      obj = made instanceof Node ? made : new Group();
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    (flags.dynamic ? dynRoot : staticRoot).add(obj);
    obj.updateMatrixWorld(true);
    if (!flags.noCol && !NO_COLLIDE.has(name)) {
      collide(obj, yaw, flags);
    }
    if (typeof obj.userData['update'] === 'function') {
      // Re-fetch each frame: props may replace their update at runtime
      updaters.push((dt) => (obj.userData['update'] as ((dt: number) => void) | undefined)?.(dt));
    }
    placed.push({ name, x, y, z, yaw });
    return obj;
  };

  /** Register prop footprint as steel plate (size and yaw). */
  const markMetal = (obj: Object3D, x: number, z: number, yaw: number) => {
    const size = (obj.userData['size'] ?? [1, 1, 1]) as number[],
      c = Math.abs(Math.cos(yaw)),
      s = Math.abs(Math.sin(yaw)),
      hx = ((size[0] ?? 1) * c + (size[2] ?? 1) * s) / 2,
      hz = ((size[0] ?? 1) * s + (size[2] ?? 1) * c) / 2;
    metalRects.push([x - hx, z - hz, x + hx, z + hz]);
  };

  const stairs = (x: number, z: number, yaw = 0, y = 0, opts: PropOpts = {}) => {
    const obj = place('stairs_metal', x, z, yaw, opts, y);
    markMetal(obj, x, z, yaw);
    return obj;
  };

  /** Catwalk platform; rails is [left, right] guard rails on each side. */
  const catwalk = (
    x: number,
    z: number,
    yaw = 0,
    y = 0,
    opts: PropOpts = {},
    rails: boolean[] = [true, true],
  ) => {
    const [l, r] = rails,
      mode = l && r ? 'both' : l ? 'left' : r ? 'right' : 'none',
      obj = place('catwalk', x, z, yaw, { ...opts, rails: mode }, y);
    markMetal(obj, x, z, yaw);
    return obj;
  };

  /**
   * Container stack: layers bottom-up with optional jitter (0 = aligned).
   * Seed and wear derive from position and level, not run RNG—the same stack is identical every run.
   * Reefer boxes attach a genset on the −x end, flush with the front wall and sill beam.
   */
  const stack = (x: number, z: number, items: StackItem[], yaw = 0, jitter = 1) => {
    const objs: Object3D[] = [];
    let y = 0;
    items.forEach(([size, color, opts = {}], level) => {
      const kind = CONTAINER[String(size)] ?? 'container20',
        [L, H] = propSpec(kind),
        off = (k: number) => (level ? (rand() * 2 - 1) * k * jitter : 0),
        cx = x + (opts.dx ?? 0) + off(0.06),
        cz = z + (opts.dz ?? 0) + off(0.04),
        // Bottom layer is never perfectly straight; corner jitter grows with height
        turn = yaw + (rand() * 2 - 1) * (level ? 0.02 : 0.012) * jitter + (opts.flip ? Math.PI : 0),
        obj = place(
          kind,
          cx,
          cz,
          turn,
          {
            color,
            seed: hashSeed(x, z, level),
            wear: opts.wear ?? 0.15 + ((hashSeed(z, x, level) % 1000) / 1000) * 0.75,
            doors: opts.doors ?? 0,
          },
          y,
        );
      markMetal(obj, cx, cz, yaw);
      if (opts.reefer) {
        const back = -(L / 2 + REEFER[0] / 2);
        place(
          'reefer_unit',
          cx + back * Math.cos(turn),
          cz - back * Math.sin(turn),
          turn,
          { seed: hashSeed(x, z, level) + 1 },
          y + CONTAINER_SILL,
        );
      }
      objs.push(obj);
      y += H;
    });
    return { top: y, objs };
  };

  /** Fence posts already placed, keyed at 10 cm: avoid duplicate posts where runs meet or meet gate posts. */
  const posts = new Set<string>(),
    postKey = (x: number, z: number) => `${Math.round(x * 10)},${Math.round(z * 10)}`,
    notePost = (x: number, z: number) => void posts.add(postKey(x, z));

  /**
   * Chain-link fence from (x0, z0) to (x1, z1) split into fence_panel sections (stretch up to 15%, min 0.7×),
   * a post at each junction unless one already exists. Collision: thin wall plus tall player-only barrier.
   */
  const fenceRun = (x0: number, z0: number, x1: number, z1: number, seed: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0),
      [panelL, panelH] = propSpec('fence_panel'),
      n = Math.max(1, Math.ceil(len / (panelL * 1.15))),
      // Panel local +x along the run; left post on the start side
      yaw = Math.atan2(-(z1 - z0), x1 - x0),
      at = (t: number): [number, number] => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t],
      free = (t: number) => !posts.has(postKey(...at(t)));
    for (let k = 0; k < n; k += 1) {
      const [cx, cz] = at((k + 0.5) / n),
        left = free(k / n),
        right = k === n - 1 && free(1),
        // Only the right post: flip panel so the left post lands on the end side
        flip = right && !left,
        mode = left && right ? 'both' : left || right ? 'left' : 'none',
        panel = place(
          'fence_panel',
          cx,
          cz,
          yaw + (flip ? Math.PI : 0),
          { seed: seed * 13 + k * 5 + 1, posts: mode },
          0,
          { noCol: true },
        );
      panel.scale.x = Math.max(0.7, len / n / panelL);
      if (left) notePost(...at(k / n));
      if (right) notePost(...at(1));
    }
    // Diagonal runs register collision in 1.5 m segments
    const parts = Math.abs(x1 - x0) < 0.01 || Math.abs(z1 - z0) < 0.01 ? 1 : Math.ceil(len / 1.5);
    for (let k = 0; k < parts; k += 1) {
      const [ax, az] = at(k / parts),
        [bx, bz] = at((k + 1) / parts);
      col(
        Math.min(ax, bx) - 0.04,
        0,
        Math.min(az, bz) - 0.04,
        Math.max(ax, bx) + 0.04,
        panelH,
        Math.max(az, bz) + 0.04,
        'metal',
      );
      col(
        Math.min(ax, bx) - 0.25,
        0,
        Math.min(az, bz) - 0.25,
        Math.max(ax, bx) + 0.25,
        6,
        Math.max(az, bz) + 0.25,
        'metal',
        { playerOnly: true },
      );
    }
  };

  const isMetal = (x: number, z: number): boolean =>
    metalRects.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);

  return {
    ctx,
    staticRoot,
    dynRoot,
    metalRects,
    updaters,
    placed,
    rand,
    M,
    MI,
    box,
    slab,
    col,
    place,
    stairs,
    catwalk,
    stack,
    fenceRun,
    notePost,
    isMetal,
  };
};

/** Level building helper. */
export type Stage = ReturnType<typeof createStage>;
