/**
 * Quay crane dimensions, colors and several styling gadgets (shared by world/quay-crane*.ts).
 *
 * Based on a feeder STS: the track gauge follows the two tracks of the terminal (QUAY.rails of world/quay.ts, 10 m);
 * The distance between the front and rear door legs on both sides is 19 m, and the clearance under the door frame is wide; the bottom height of the main beam is 33 m; the boom is placed flat in the working position and extends 45 m out of the seaside track; the rear extension is 12 m;
 * The top height of the A-shaped tower is approximately 55 m.
 * Coordinates: x is the x of the world (the direction of the boom, the larger it is, the farther to the sea), y is upward, z is the z of the world (each crane swings according to its center zc).
 */
import type { BufferGeometry } from '../three/binds';
import { BufferAttribute, Matrix4, Vector3 } from '../three/binds';
import { box, cyl, type RGB, type V3 } from '../props/kit';
import { propSpec } from '../props/runtime';
import { QUAY } from './quay';

/** Main scale. */
export const CRANE = {
  land: QUAY.rails[0],
  sea: QUAY.rails[1],
  /** How far are the two legs on the same track from the center of the crane (along z). */
  legZ: 9.5,
  railTop: QUAY.railTop,
  /** Door legs: the cross-sectional side lengths of the bottom and top; the height of the top of the door legs (bottom of the door frame beam). */
  leg: { bottom: 1.3, top: 1.0, topY: 31 },
  /** The height of the mast beam (connecting the two legs on the same track along z); the height of the lower beam (connecting the land and sea side legs along x). */
  portalH: 2,
  lowTieY: 15,
  /** Main beam: the distance, width, height, and bottom height of the center line of the two box beams from the center of the crane; x of the rear extension end, hinge point of the boom, and boom head. */
  girder: {
    z: 2.8,
    w: 1.1,
    h: 2.2,
    y: 33,
    back: QUAY.rails[0] - 12,
    hinge: QUAY.rails[1] + 1.2,
    tip: QUAY.rails[1] + 45,
  },
  /** The beam height of the boom head (it tapers outward beyond the hinge point). */
  tipH: 1.4,
  /** A-shaped tower: x of front and rear legs, x, y of top, half-width. */
  apex: { front: QUAY.rails[1], back: QUAY.rails[0] + 3.5, x: QUAY.rails[1] - 1.5, y: 55, z: 2.2 },
  /** The car stopped above the center line of the freighter. */
  trolleyX: QUAY.shipX,
  /** The ceiling of the box held by the spreader is high. */
  boxTop: 22,
} as const;
/** The top of the main beam (bottom of the trolley track) is high. */
export const GIRDER_TOP = CRANE.girder.y + CRANE.girder.h;
/** How far is the outer side of the main beam from the center of the crane. */
export const GIRDER_OUT = CRANE.girder.z + CRANE.girder.w / 2;
/** The height of the grating surface of the walkway outside the main beam (0.4 m above the bottom of the beam). */
export const WALK_Y = CRANE.girder.y + 0.4;
/** The height of the door legs (top of the balance beam): the stacked two-stage trolley and balance beam are 1.6 m higher than the top of the rail. */
export const LEG_FOOT = CRANE.railTop + 1.6;
/** The length of the cross-section side of the door leg at height y (in points). */
export const legWidth = (y: number) =>
  CRANE.leg.bottom +
  ((CRANE.leg.top - CRANE.leg.bottom) * (y - LEG_FOOT)) / (CRANE.leg.topY - LEG_FOOT);
/**
 * The ear plates of the tower legs and tie rods: outside the walkway (the outer edge of the walkway is at GIRDER_OUT + 0.95), and the center is LUG_Z away from the center of the crane;
 * Far enough away, when the inner side of the tower legs rises to the height of the car roof, it is still outside the car frame (±(girder.z + 0.45)).
 */
export const LUG_Z = GIRDER_OUT + 1.65;
/** The height of the center of the ear plate (the ear plate sits on the top of the overhang, and the top of the overhang is the bottom surface of the walkway grille). */
export const LUG_Y = WALK_Y - 0.03 + 0.3;
/** The length, height, and width of the 40-foot box (dimension chart of the prop). */
const [BOX_LEN, BOX_HEIGHT, BOX_W] = propSpec('container40');
export const BOX = { len: BOX_LEN, h: BOX_HEIGHT, w: BOX_W };
/** Car: wheel radius, wheel axle height (the wheels are pressed on the 0.15 m high car track); the bottom of the car frame is at the height of the wheel axle, and the lifting wire rope hangs from the bottom of the car frame. */
export const TROLLEY = { wheelR: 0.3, axle: GIRDER_TOP + 0.15 + 0.3 };
/** The height difference of each layer of the spreader: the bottom of the twist lock box to the center of the main beam of the spreader, the center of the main beam to the bottom of the upper shelf, and the bottom of the upper shelf to the center of the upper shelf pulley. */
export const SPREADER = { lock: 0.43, head: 0.275, sheave: 0.8 };

/**
 * Two cranes: one is in the bow area (four sets of trolleys fall between the dock bitts: the bitts are at z −22, −12, −2, and 9), there is a collision;
 * One is at the stern of the same ship, behind the living building (outside the fence, no collision is built, the track of the dock cannot be laid there, so the crane has to bring its own section).
 */
export const CRANE_SITES = {
  main: { zc: -7, id: 'QC 07', solid: true },
  second: { zc: -76, id: 'QC 08', solid: false },
} as const;
export type CraneSite = (typeof CRANE_SITES)[keyof typeof CRANE_SITES];

/** Color and distressing. UNTINTED means no additional dyeing (the material itself is already dark steel, glass, and warning patterns). */
export const STEEL_BLUE: RGB = [0.62, 0.72, 0.9];
export const YELLOW: RGB = [1, 0.95, 0.85];
export const WHITE: RGB = [0.95, 0.95, 0.96];
export const GALV: RGB = [0.9, 0.9, 0.92];
export const UNTINTED: RGB = [1, 1, 1];
export const CLEAN = { ground: 0, streaks: 0.25 };
/** Door legs and trolleys that are close to the floor: The ones that are close to the floor are darker. */
export const LOW = { ground: 0.35, groundH: 1.5, streaks: 0.35 };

/** The beam height of the main beam at x: the same height within the hinge point, and the boom tapers linearly outward to the boom head. */
export const girderH = (x: number) =>
  x <= CRANE.girder.hinge
    ? CRANE.girder.h
    : CRANE.girder.h +
      ((CRANE.tipH - CRANE.girder.h) * (x - CRANE.girder.hinge)) /
        (CRANE.girder.tip - CRANE.girder.hinge);
/** The base height of the main beam at x. */
export const girderBottom = (x: number) => GIRDER_TOP - girderH(x);

const UP = new Vector3(0, 1, 0);
const ACROSS = new Vector3(1, 0, 0);

/** The cross-section direction of rod a→c: side is horizontal (along x when the rod is vertical), normal is perpendicular to side and rod. */
export const beamBasis = (a: V3, c: V3) => {
  const dir = new Vector3(...c).sub(new Vector3(...a)).normalize(),
    side = new Vector3().crossVectors(dir, Math.abs(dir.y) > 0.999 ? ACROSS.clone().cross(UP) : UP);
  if (side.lengthSq() < 1e-6) side.copy(ACROSS);
  side.normalize();
  return { dir, side, normal: new Vector3().crossVectors(side, dir) };
};

/** Square section beam between two points: section w along side of beamBasis, d along normal. */
export const beam = (a: V3, c: V3, w: number, d = w): BufferGeometry => {
  const { dir, side, normal } = beamBasis(a, c),
    from = new Vector3(...a),
    to = new Vector3(...c),
    len = from.distanceTo(to);
  const m = new Matrix4()
    .makeBasis(side, dir, normal)
    .setPosition(from.add(to).multiplyScalar(0.5));
  return box(w, len, d, Infinity).applyMatrix4(m);
};

/**
 * Vertical square frustum (door leg): bottom side w0, top side w1, height h, and the bottom center is at (x, y, z). The four surfaces are flat (the normals are calculated according to the surface and are not smooth);
 * The texture coordinates are in meters (u is horizontal along the side and v is high along the side). Like the box, the warning pattern will not be elongated.
 */
export const taperBox = (w0: number, w1: number, h: number, [x, y, z]: V3): BufferGeometry => {
  const geo = cyl((w1 / 2) * Math.SQRT2, (w0 / 2) * Math.SQRT2, h, 4, false, 1)
    .rotateY(Math.PI / 4)
    .translate(x, y + h / 2, z)
    .toNonIndexed();
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position'),
    nrm = geo.getAttribute('normal');
  if (!pos || !nrm) return geo;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    const flat = Math.abs(nrm.getY(i)) > 0.5,
      alongZ = Math.abs(nrm.getX(i)) > Math.abs(nrm.getZ(i));
    uv[i * 2] = alongZ ? pos.getZ(i) : pos.getX(i);
    uv[i * 2 + 1] = flat ? pos.getZ(i) : pos.getY(i);
  }
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  return geo;
};

/** The swing length of the spreader is from the bottom of the trolley frame to the center of the upper pulley of the spreader. */
export const ROPE_LEN =
  TROLLEY.axle - (CRANE.boxTop + SPREADER.lock + SPREADER.head + SPREADER.sheave);

/**
 * The spreader swings: it swings according to the natural frequency of a single pendulum √ (g / L), and the swing amplitude slowly increases and decreases with the gusts of wind; the phase staggers the two units. Returns the angle around x,z.
 */
export const spreaderSway = (t: number, phase: number) => {
  const w = Math.sqrt(9.81 / ROPE_LEN),
    gust = 0.55 + 0.45 * Math.sin(0.11 * t + phase * 1.7);
  return {
    x: 0.007 * gust * Math.sin(w * t + phase),
    z: 0.0045 * gust * Math.sin(w * 1.05 * t + phase + 1.2),
  };
};
