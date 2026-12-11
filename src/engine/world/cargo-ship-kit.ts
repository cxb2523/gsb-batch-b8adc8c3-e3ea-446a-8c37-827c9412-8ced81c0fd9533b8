/**
 * The main dimensions, ship shape and color of the cargo ship (common to world/cargo-ship*.ts).
 *
 * Based on a 120 m class container feeder ship: total length 120 m, molded width 20 m, molded depth 10 m; no ballast when berthing, draft 3 m, main deck 7 m above the water,
 * A large section of the red antifouling paint below the design draft (approximately 6 m) is exposed above the water surface. Cargo holds amidships, five 40' berths and one 20' berth, superstructure and engine room aft.
 *
 * Coordinates: World coordinates, the ship's bow is facing +z (this side of the dock), and the starboard side is docked (the side of −x). The length of the ship is represented by u: stern sealing plate u = 0, bow u = 120,
 * World z = SHIP.sternZ + u. The boat shape is an analytical expression, not a position table:
 * - Cross-section: flat bottom, radius 1.6 m at the bilge, straight sides upward;
 * - Bow: the parallel center body reaches u 84, and then retracts into the bow pillar according to the power function; the upper waterline is plump (floating outward), and the lower one is thin; the bow pillar tilts forward;
 * A bulbous bow (a separate ellipsoid) underwater;
 * - Stern: Square stern, the bottom of the sealing plate is above the waterline; the bottom of the ship below the sealing plate retracts into the skeg along a line that draws forward, and below is the rudder and propeller;
 * - Sheer: straight amidships, 1.2 m upward toward the bow and 0.4 m toward the stern; arched 0.2 m in the middle of the deck. u 106 forward is the forecastle (the deck is 2.4 m higher,
 * outer ring 1.1 m bulwark), u 8 aft is the stern mooring deck (outer ring 1 m bulwark).
 */
import type { PropBuilder, RGB } from '../props/kit';
import type { BufferGeometry } from '../three/binds';
import { QUAY } from './quay';

/** Main scale. */
export const SHIP = {
  /** x of the center line of the ship (according to the wharf, the quay crane trolley also stops here). */
  x: QUAY.shipX,
  /** The z of the stern deck; the captain. */
  sternZ: -125,
  length: 120,
  /** Half width, molded depth, draft (ballast). */
  half: 10,
  depth: 10,
  draft: 3,
  /** Bilge fillet radius. */
  bilge: 1.6,
  /** Parallel to the front and rear ends of the midbody (u). */
  parallel: [30, 84] as const,
  /** Where does the forecastle begin (u), how high it is above the main deck, and how high the bulwarks are. */
  /** How much higher is the centerline of the deck than the side of the ship (beam camber). */
  camber: 0.2,
  forecastle: { from: 106, rise: 2.4, bulwark: 1.1 },
  /** The bulwark of the aft mooring deck: where it ends (u, the rear wall of the accommodation building) and how high it is. */
  poop: { to: 8, bulwark: 1.0 },
  /** Forepost: u at waterline, deck, keel. */
  stem: { water: 116.5, top: 120, keel: 114 },
  /** The height of the bottom of the square stern cover (world y); the line below the cover where the bottom of the ship retracts into the skeg is at the keel u. */
  transomY: 1.2,
  runKeel: 26,
} as const;
/** The world y of the keel bottom, waterline, main deck (midships). */
export const WATERLINE = QUAY.sea;
export const KEEL = WATERLINE - SHIP.draft;
export const DECK = KEEL + SHIP.depth;
/** The upper edge of the antifouling paint on the bottom of the boat and the upper edge of the black waterline strip (above and above the design draft). */
export const PAINT = { antifoul: 1.5, bootTop: 2.2 };

/** World z ↔ along the length of u. */
export const zOf = (u: number) => SHIP.sternZ + u;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** The sheer of the main deck (0 amidships, 1.2 m towards the bow, 0.4 m towards the stern). */
const sheer = (u: number) => 1.2 * clamp01((u - 70) / 50) ** 2 + 0.4 * clamp01((40 - u) / 40) ** 2;
/** The height of the deck at u (the forecastle section is the forecastle deck). */
export const deckAt = (u: number) =>
  DECK + sheer(u) + (u >= SHIP.forecastle.from ? SHIP.forecastle.rise : 0);
/** The upper edge of the hull at u (the two sections from the forecastle and the stern mooring deck to the top of the bulwark). */
export const shellTop = (u: number) =>
  deckAt(u) +
  (u >= SHIP.forecastle.from ? SHIP.forecastle.bulwark : u < SHIP.poop.to ? SHIP.poop.bulwark : 0);

/** y The u on the front edge of the bow post at the height: above the waterline, it tilts forward to the deck, and below it, it reaches the keel aft. */
export const stemU = (y: number) => {
  const { water, top, keel } = SHIP.stem;
  return y >= WATERLINE
    ? water + (top - water) * clamp01((y - WATERLINE) / (shellTop(top) - WATERLINE)) ** 1.3
    : water - (water - keel) * clamp01((WATERLINE - y) / (WATERLINE - KEEL)) ** 1.5;
};
/** Depth ratio below the bottom of the deck (bottom of deck 0, keel 1). */
const belowTransom = (y: number) => clamp01((SHIP.transomY - y) / (SHIP.transomY - KEEL));
/** y is the rearmost u of the hull at the height: above the bottom of the sealing plate is the sealing plate (u 0), the bottom of the ship below is pulled forward, and it reaches the keel as runKeel; it is continuous at the bottom of the sealing plate. */
export const sternU = (y: number) => SHIP.runKeel * belowTransom(y) ** 0.7;

/** The half-breadth of the amidships cross-section at height y (flat bottom, bilge radius, straight side). */
const midHalf = (y: number) => {
  const { half, bilge } = SHIP,
    d = y - KEEL;
  return d >= bilge ? half : half - bilge + Math.sqrt(Math.max(0, bilge ** 2 - (bilge - d) ** 2));
};

/** The shrinkage coefficient of the bow: the upper waterline is plump (outward), and the lower one is thin. */
const foreFactor = (u: number, y: number) => {
  const from = SHIP.parallel[1],
    t = clamp01((u - from) / Math.max(1e-6, stemU(y) - from)),
    hy = clamp01((y - KEEL) / (shellTop(SHIP.length) - KEEL)),
    p = 1.7 + 0.9 * hy,
    q = 0.8 - 0.35 * hy;
  return (1 - t ** p) ** q;
};
/** Shrinkage coefficient of the stern: the width of the sealing plate is received above the sealing plate (0.82 at the deck, 0.55 at the bottom of the sealing plate), and the skeg is retracted below the sealing plate. */
const aftFactor = (u: number, y: number) => {
  const to = SHIP.parallel[0],
    r = 0.55 + 0.27 * clamp01((y - SHIP.transomY) / (DECK - SHIP.transomY)),
    above = r + (1 - r) * (1 - (1 - clamp01(u / to)) ** 2.2);
  if (y >= SHIP.transomY) return above;
  // Below the bottom of the sealing board: press the waterline at the bottom of the sealing board to retract inward, and the further down you go, the earlier you will do it; when you first reach the bottom of the sealing board, the index tends to 0, and connects with the waterline at the bottom of the sealing board.
  const k = belowTransom(y),
    s0 = sternU(y);
  return above * clamp01((u - s0) / Math.max(1e-6, to - s0)) ** (0.55 * Math.min(1, 4 * k));
};

/** The half-width of the hull at (u, y); u is first clamped to the boundary of the bow and stern (points outside the boundary are collected on the bow post and stern end, and the triangle is degenerated). */
export const halfBreadth = (u: number, y: number) => {
  const uu = Math.min(stemU(y), Math.max(sternU(y), u));
  return midHalf(y) * foreFactor(uu, y) * aftFactor(uu, y);
};
/** The deck surface height (including beam arch) at u and dx from the center line: the equipment on the deck is sitting on this. */
export const deckTop = (u: number, dx: number) => {
  const y = deckAt(u),
    w = halfBreadth(u, y);
  return y + SHIP.camber * (1 - Math.min(1, (dx / Math.max(w, 1e-6)) ** 2));
};
/** Clamp u into the front and rear boundaries of the hull at height y. */
export const clampU = (u: number, y: number) => Math.min(stemU(y), Math.max(sternU(y), u));

/**
 * Cargo holds: center u and length of each hold (five 40', one 20' in the bow). 1 m between the cabins is the lashing bridge.
 * The center of the second bay is at u 49 (world z −76), facing the spreader of QC 08.
 */
export const BAYS = [
  { u: 35.8, len: 12.2, rows: 7 },
  { u: 49, len: 12.2, rows: 7 },
  { u: 62.2, len: 12.2, rows: 7 },
  { u: 75.4, len: 12.2, rows: 7 },
  { u: 88.6, len: 12.2, rows: 7 },
  { u: 98.8, len: 6.1, rows: 5 },
] as const;
/** Hatch: How high is the coaming above the deck, and how thick is the hatch cover; each row of boxes is 2.5 m wide (half width of hatch = number of rows × 1.25). */
export const HATCH = { coaming: 1.3, cover: 0.45, pitch: 2.5 };
/** Fairleads: two places on the forecastle bulwark and two places on the stern mooring deck bulwark (u, how high from the deck). The cable goes out from here. */
export const FAIRLEADS = [
  { u: 117.6, dy: 0.6 },
  { u: 108.8, dy: 0.6 },
  { u: 6.9, dy: 0.5 },
  { u: 0.8, dy: 0.5 },
] as const;
/** The front and rear (u) of the superstructure (living building): the rear is connected to the mooring deck and the free-fall lifeboat at the stern, and the front is the passage in front of the first cabin. */
export const HOUSE = { u0: 8, u1: 22 };

/** color. The hull is dark green, with red antifouling paint on the bottom, and a black waterline strip in the middle; the superstructure is white, and the chimney is company color (dark green bottom, white strip, and black top). */
export const HULL_GREEN: RGB = [0.07, 0.15, 0.11];
export const ANTIFOUL: RGB = [0.5, 0.13, 0.1];
export const BOOT_TOP: RGB = [0.07, 0.07, 0.075];
export const DECK_GREY: RGB = [0.2, 0.22, 0.21];
export const HOUSE_WHITE: RGB = [0.93, 0.93, 0.91];
export const UNTINTED: RGB = [1, 1, 1];
/** There is no darkness "close to the ground" on a ship: the waterline is not the ground. */
export const CLEAN = { ground: 0, streaks: 0.3 };
/** The hull and hatch covers are aged: vertical rust stains washed down by rain and scattered rust spots. */
export const WEATHERED = {
  ground: 0,
  streaks: 0.45,
  blotch: 0.06,
  blotchColor: [0.4, 0.27, 0.18] as RGB,
};

/** Ship name, port of registry, IMO number (fictitious). */
export const NAME = { ship: 'HALDEN TRADER', port: 'MONROVIA', imo: 'IMO 9604418' };

/** The words sprayed on the ship (ship name, draft figure, serial number). */
export const PAINTED_TEXT = { color: 'white', font: 'sans' };
/** Deck lighting color (HDR, warmer white). */
export const DECK_LAMP = [5, 4.7, 4];
/** Part materials used in several files: galvanized steel, dark steel. */
export const galv = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('steel_galv', geo, [0.9, 0.9, 0.92], CLEAN);
export const dark = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('steel_dark', geo, UNTINTED, CLEAN);
