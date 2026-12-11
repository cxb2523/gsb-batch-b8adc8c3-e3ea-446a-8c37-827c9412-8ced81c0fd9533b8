/**
 * The tender docks next to Ladder No. 2 on the pier: swing the boat, pull the two mooring cables, calculate the collision box, and let the boat sway with the ups and downs of the sea every frame.
 * The boat's position is aligned with the extraction point (LevelDef's extraction, 29 / 20) and the dock's ladder (QUAY.ladderZ in world/quay.ts).
 */
import type { GameContext } from '../context';
import { matsOf } from '../props/runtime';
import { Box3, Vector3, type Object3D } from '../three/binds';
import { createLamps } from './lamps';
import { createMooring, quayEnds, type MooringLine } from './mooring';
import { QUAY } from './quay';
import { BOAT_BOX, BOAT_DRAFT, BOAT_LINES, BOAT_REACH, buildRescueBoat } from './rescue-boat';

/** The center line of the ship is away from the shore wall: the outer skin of the starboard fender is left 6 cm (the fender does not touch the shore wall when rolling); the center line of the ship is 1 m north of the ladder. */
const BERTH = { x: QUAY.x + BOAT_REACH + 0.06, z: QUAY.ladderZ + 1 };
/** The boat is placed on the dock floor when the prop is displayed ( showcaseBackdrop in backdrop.ts ). */
const SHOWCASE = { x: 22, z: 13 };
/** Four points for measuring the height of the sea surface (local coordinates of the hull): x at the bow and stern, and z at both sides; the ship has inertia in response to waves, with a time constant of 0.4 s. */
const PROBES = { bow: 3.0, stern: -2.9, beam: 1.2, lag: 0.4 };

type Sea = (x: number, z: number) => number;
type P3 = readonly [number, number, number];

/** Two cables: The position of the point on the ship in the world determines which bitt to pick (look 3 m forward for the bow cable, 3 m back for the stern cable). */
const mooringLines = (root: Object3D): MooringLine[] => {
  const nearest = (z: number) =>
      QUAY.bollardZ.reduce((best, b) => (Math.abs(b - z) < Math.abs(best - z) ? b : best)),
    line = (boat: readonly P3[], ahead: number): MooringLine => {
      const last = new Vector3(...boat.at(-1)!).applyMatrix4(root.matrixWorld);
      return { boat, ...quayEnds(last, nearest(last.z + ahead)) };
    };
  return [line(BOAT_LINES.bow, 3), line(BOAT_LINES.stern, -3)];
};

/** Following the posture of the sea surface: the average sea surface height (minus the calm sea surface) of the four points becomes ups and downs, the difference before and after becomes pitch, the left and right difference becomes roll, and then first-order smoothing is performed. */
const followSea = (probe: Record<'bow' | 'stern' | 'port' | 'stbd', Vector3>, seaY: number) => {
  const pose = { heave: 0, pitch: 0, roll: 0 };
  return (dt: number, sea: Sea) => {
    const h = (p: Vector3) => sea(p.x, p.z) - seaY,
      [b, s, p, r] = [h(probe.bow), h(probe.stern), h(probe.port), h(probe.stbd)],
      k = 1 - Math.exp(-dt / PROBES.lag);
    // The local x of the hull is towards the bow: pitch about z (the bow height is positive), roll about x (the starboard height is negative)
    pose.heave += ((b + s + p + r) / 4 - pose.heave) * k;
    pose.pitch += (Math.atan2(b - s, PROBES.bow - PROBES.stern) - pose.pitch) * k;
    pose.roll += (-Math.atan2(r - p, 2 * PROBES.beam) - pose.roll) * k;
    return pose;
  };
};

/**
 * Build the ship and dock it; seaY is the calm sea level of the level. During the showcase, the boat is placed on the ground without moving and no cables are pulled.
 * Returns the root and cable to be added to the scene (mooring, not shown), the collision box of the world coordinates, and the update of each frame.
 * (sea is the height of the sea surface; the time pass null cannot be obtained yet, and the ship maintains the attitude of the previous frame).
 */
export const berthRescueBoat = (
  ctx: GameContext,
  uTime: { value: number },
  seaY: number,
  showcase: boolean,
) => {
  const boat = buildRescueBoat(ctx, createLamps(uTime)),
    base = showcase
      ? new Vector3(SHOWCASE.x, BOAT_DRAFT, SHOWCASE.z)
      : new Vector3(BERTH.x, seaY, BERTH.z);
  boat.root.position.copy(base);
  // The bow of the ship is facing north (+z), and the starboard side is docked.
  boat.root.rotation.y = -Math.PI / 2;
  boat.root.updateMatrixWorld(true);
  const box = new Box3(new Vector3(...BOAT_BOX.min), new Vector3(...BOAT_BOX.max)).applyMatrix4(
      boat.root.matrixWorld,
    ),
    mooring = showcase ? null : createMooring(mooringLines(boat.root), matsOf(ctx).get('rope')),
    local = (x: number, z: number) =>
      new Vector3(x, 0, z).applyQuaternion(boat.root.quaternion).add(base),
    follow = followSea(
      {
        bow: local(PROBES.bow, 0),
        stern: local(PROBES.stern, 0),
        port: local(0, -PROBES.beam),
        stbd: local(0, PROBES.beam),
      },
      seaY,
    );
  const update = (dt: number, sea: Sea | null) => {
    if (showcase || !sea) return;
    const pose = follow(dt, sea);
    boat.root.position.y = base.y + pose.heave;
    boat.hull.rotation.z = pose.pitch;
    boat.hull.rotation.x = pose.roll;
    mooring?.update(boat.hull);
  };
  mooring?.update(boat.hull);
  return {
    root: boat.root,
    mooring: mooring?.mesh ?? null,
    base,
    collider: { min: box.min.toArray(), max: box.max.toArray() },
    update,
  };
};
