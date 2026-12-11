/**
 * The enemy display page (? show=enemies, developed): by &eshow= Procedurally 235 -
 * - Both (default): one Spotter Drone, one Lurcher Drone, no action, modeling and mobility;
 * - Spatter / lurcher: just one, close look;
 * - fight: three Lucer Drone, two Sp one in combat (seeing perception, locating, firing);
 * - Dead: one in each, falling and falling.
 * & & & & & & & & & & & & & & & & & & & & & & / & & & & & & & & & PBC = & 73) & & & & & &  Expenditures = 1 & & & & & & & = & & & = & & = & & & = & & = & & & & = & & = & & & & = & & = &  Within & & & & & meet & & 8.6 = & & & & = & & & & & & = & & & & / &  / & & = & & & & & / & / & / & &
 *
 * The camera does not write dead, and the ball is surrounded by the enemy's body at birth (reach.ts, hit, without additional grids Sponsoring the con, etc.),
 * From the angle of each view, the upper angle, the entire frame (the narrow one in two directions).
 */
import { Box3, Sphere, Vector3 } from '../../three/binds';
import type { GameContext } from '../../context';
import { createEnemies } from './create';
import { ENEMY_REACH } from './reach';

type Enemies = Awaited<ReturnType<typeof createEnemies>>;
/** From which angle (degree, 0 is from +z to -z, to right Instruction, angle (degree), starting with a few seconds (to be mobile, to be fought). */
type View = { azimuth: number; elevation: number; preroll: number };

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const FRAME = 1 / 60;
const DEG = Math.PI / 180;
/** The amount of space left around the frame (multiple of the radius); the size of the frame (m) 62. */
const MARGIN = 1.2;
const FALLBACK_RADIUS = 2;
const FALLBACK_FOV = 50;

const run = (enemies: Enemies, seconds: number) => {
  for (let k = Math.round(seconds / FRAME); k > 0; k -= 1) enemies.update(FRAME);
};

/** Each perspective: which enemies were born and from which perspective. */
const SETUPS: Record<string, (e: Enemies) => View> = {
  spotter: (e) => {
    e.spawn('spotter', v(0, 1.5, 0), { passive: true, hover: 1.5, patrolRadius: 0, yaw: -0.4 });
    return { azimuth: 30, elevation: 8, preroll: 1.5 };
  },
  lurcher: (e) => {
    e.spawn('lurcher', v(0, 0, 0), {
      passive: true,
      yaw: -0.5,
      patrolLine: [v(-1, 0, 1), v(1, 0, -1)],
    });
    return { azimuth: 35, elevation: 18, preroll: 2 };
  },
  both: (e) => {
    e.spawn('lurcher', v(0.8, 0, 0.4), { passive: true, yaw: -0.6 });
    e.spawn('spotter', v(-1.2, 2.4, -1), { passive: true, hover: 2.4, patrolRadius: 0, yaw: -0.3 });
    return { azimuth: 20, elevation: 10, preroll: 2.5 };
  },
  fight: (e) => {
    // A circle around the square, and the fight moves towards the player.
    for (const deg of [-50, 10, 70])
      e.spawn('lurcher', v(5 * Math.sin(deg * DEG), 0, -5 * Math.cos(deg * DEG)), {
        state: 'alert',
      });
    e.spawn('spotter', v(-4, 4, -5), { state: 'alert' });
    e.spawn('spotter', v(3.5, 5.5, -7), { state: 'alert' });
    return { azimuth: 25, elevation: 15, preroll: 5 };
  },
  dead: (e) => {
    const lurcher = e.spawn('lurcher', v(0.6, 0, 0), { passive: true, yaw: 0.4 }),
      spotter = e.spawn('spotter', v(-0.8, 2.5, -0.5), {
        passive: true,
        hover: 2.5,
        patrolRadius: 0,
      });
    run(e, 0.6);
    lurcher?.damage(999, lurcher.pos, v(-0.5, 0, -1).normalize(), 'body');
    spotter?.damage(999, spotter.pos, v(1, 0, 0), 'body');
    return { azimuth: 40, elevation: 28, preroll: 2.5 };
  },
};

/** On the field, the body of the enemy is surrounded by a ball (each body ball). */
const bounds = (enemies: Enemies) => {
  const box = new Box3(),
    sphere = new Sphere(),
    center = new Vector3();
  for (const e of enemies.list) {
    const r = ENEMY_REACH[e.type];
    if (!r) continue;
    center.set(e.pos.x, e.pos.y + r.lift, e.pos.z);
    box.union(
      new Box3().setFromCenterAndSize(center, new Vector3(2, 2, 2).multiplyScalar(r.reach)),
    );
  }
  if (box.isEmpty()) sphere.set(v(0, 1, 0), FALLBACK_RADIUS);
  else box.getBoundingSphere(sphere);
  return sphere;
};

/** Look at the Peacebuilding Commission, look at the angle, and put the entire surrounding frame into the camera position (vertical view fov, width-to-spect). */
const frame = (sphere: Sphere, view: View, fovDeg: number, aspect: number) => {
  const halfV = (fovDeg * DEG) / 2,
    halfH = Math.atan(Math.tan(halfV) * aspect),
    dist = (sphere.radius * MARGIN) / Math.sin(Math.min(halfV, halfH)),
    az = view.azimuth * DEG,
    el = view.elevation * DEG,
    c = sphere.center;
  return {
    cam: [
      c.x + dist * Math.cos(el) * Math.sin(az),
      c.y + dist * Math.sin(el),
      c.z + dist * Math.cos(el) * Math.cos(az),
    ],
    target: [c.x, c.y, c.z],
  };
};

export const showcaseEnemies = async function showcaseEnemies(ctx: GameContext) {
  const enemies = await createEnemies(ctx),
    params = (ctx.params ?? {}) as { eshow?: string; epre?: string; efreeze?: string };
  (ctx as { enemies?: unknown }).enemies = enemies;
  const view = (SETUPS[params.eshow ?? 'both'] ?? SETUPS['both']!)(enemies),
    preroll =
      params.epre !== undefined && Number.isFinite(Number(params.epre))
        ? Number(params.epre)
        : view.preroll,
    frozen = Boolean(params.efreeze),
    camera = (ctx as { camera?: { fov?: number; aspect?: number } }).camera;
  // View by place of birth (pre-push): Spotter Drone will fly away during the war, push back and forth too far.
  const shot = frame(bounds(enemies), view, camera?.fov ?? FALLBACK_FOV, camera?.aspect ?? 1);
  run(enemies, preroll);
  return {
    ...shot,
    update(dt: number): void {
      if (!frozen) enemies.update(dt);
    },
  };
};
