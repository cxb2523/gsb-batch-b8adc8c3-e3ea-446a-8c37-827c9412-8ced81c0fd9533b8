/**
 * The assembly of the vision (called by world/backdrop.ts): the port level is placed with the tender boat, two quay cranes, the freighter and the port vision, and the river bank level is placed with the inland vision;
 * Both have gulls and a shared light lot. The spreader shaking, freighter radar, wind turbines, and response boats following the waves are updated every frame.
 * This layer is a newly written assembly; there are two interface conventions that are used and are not determined here: tag 'backdrop' when the collision box is handed over to physics, and do not press the enemy by default.
 * Pathfinding grid (physics click this box to see the perspective), returned stats (logged when world/backdrop.ts is displayed).
 */
import type { GameContext } from '../context';
import { Group, type Mesh, type Object3D } from '../three/binds';
import { berthRescueBoat } from './boat-berth';
import { buildCargoShip } from './cargo-ship-berth';
import { buildHarbourSkyline } from './harbour-skyline';
import { levelInlandBackdrop } from './inland-backdrop';
import { createLamps, type Lamps } from './lamps';
import { resolveLevelDef } from './levels';
import type { LevelTerrainDef } from './levels/types';
import { buildQuayCranes } from './quay-crane';
import { CRANE_SITES, spreaderSway } from './quay-crane-kit';
import { buildSeabirds } from './seabirds';

/** Several parts of the perspective that can be displayed individually (the showcaseBackdrop in world/backdrop.ts selects by name). */
export const levelCrane = ['crane', 'ship', 'boat', 'sky'];

interface Aabb {
  min: readonly number[];
  max: readonly number[];
  noNav?: boolean;
}
interface Physics {
  addBox?: (min: unknown, max: unknown, opts?: object) => unknown;
}

/** The number of triangles and grids in the distant view (logged during presentation). */
const statsOf = (root: Object3D) => {
  let tris = 0,
    drawCalls = 0;
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    drawCalls += 1;
    const geo = mesh.geometry,
      count = geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0);
    tris += count / 3;
  });
  return { tris: Math.round(tris), drawCalls };
};

/** Several parts of the port checkpoint (wants said which parts should be built; none of the riverside checkpoints should be built). */
const harbourParts = (
  ctx: GameContext,
  lamps: Lamps,
  wants: (name: string) => boolean,
  showcase: boolean,
) => ({
  boat: wants('boat')
    ? berthRescueBoat(ctx, lamps.uTime, resolveLevelDef(ctx.params).terrain.seaY, showcase)
    : null,
  // The one on the pier, and the second one at the stern of the same boat, outside the fence.
  cranes: wants('crane')
    ? buildQuayCranes(ctx, lamps, [CRANE_SITES.main, CRANE_SITES.second])
    : null,
  ship: wants('ship') ? buildCargoShip(ctx, lamps) : null,
  skyline: wants('sky') ? buildHarbourSkyline(ctx, lamps) : null,
});

/**
 * Build a vision. only build part of it (for display); during the showcase, the tender is placed on the dock ground and no collision is built;
 * riverbank is the site range of the river bank level (do not put things in the port, replace them with inland vistas), and null is the port level.
 */
export const levelBackdrop = (
  ctx: GameContext,
  {
    only = null,
    showcase = false,
    riverbank = null,
  }: {
    only?: string | null;
    showcase?: boolean;
    riverbank?: Pick<LevelTerrainDef, 'min' | 'max' | 'quayX'> | null;
  } = {},
) => {
  const wants = (name: string) => !only || only === name,
    root = new Group(),
    lamps = createLamps(),
    { boat, cranes, ship, skyline } = harbourParts(
      ctx,
      lamps,
      riverbank ? () => false : wants,
      showcase,
    );
  root.name = 'backdrop';
  if (boat) {
    root.add(boat.root);
    if (boat.mooring) root.add(boat.mooring);
  }
  for (const part of [cranes, ship, skyline]) if (part) root.add(part.root);
  // Riverside checkpoint: surrounded by inland industrial areas, not a port
  if (riverbank && wants('sky')) root.add(levelInlandBackdrop(ctx, lamps, riverbank));
  if (wants('sky') || wants('crane')) root.add(buildSeabirds(lamps.uTime));
  const lampMesh = lamps.build();
  if (lampMesh) {
    lampMesh.name = 'backdrop-lamps';
    lampMesh.frustumCulled = false;
    root.add(lampMesh);
  }
  ctx.scene?.add(root);
  addColliders(ctx, [
    ...(cranes?.cranes.flatMap((c) => c.colliders) ?? []).map((box) => [box, 'metal'] as const),
    ...(ship?.colliders ?? []).map((box) => [box, 'metal'] as const),
    ...(boat && !showcase ? [[boat.collider, 'rubber'] as const] : []),
  ]);
  let time = 0;
  const update = (dt: number) => {
    time += dt;
    lamps.uTime.value = time;
    // The spreader is hung on the wire rope (spreaderSway from world/quay-crane-kit.ts, two staggered)
    cranes?.cranes.forEach(({ spreader }, i) => {
      const sway = spreaderSway(time, i * 2.1);
      spreader.rotation.x = sway.x;
      spreader.rotation.z = sway.z;
    });
    ship?.update(time);
    skyline?.update(time);
    // The height of the sea surface is given by the ground module (seaHeight of world/ground.ts), which is built after the perspective
    const seaHeight = (ctx as { ground?: Record<string, unknown> }).ground?.['seaHeight'];
    boat?.update(
      dt,
      typeof seaHeight === 'function' ? (seaHeight as (x: number, z: number) => number) : null,
    );
  };
  update(0);
  return { update, root, stats: statsOf(root) };
};

/** Leave the collision box of the distant view to physics: all are marked as backdrop, and the enemy's pathfinding grid is not pressed by default (except for the box itself with noNav: false). */
const addColliders = (ctx: GameContext, boxes: ReadonlyArray<readonly [Aabb, string]>) => {
  const physics = (ctx as { physics?: Physics }).physics;
  if (!physics?.addBox) return;
  for (const [box, surface] of boxes)
    physics.addBox(box.min, box.max, { surface, tag: 'backdrop', noNav: box.noNav !== false });
};
