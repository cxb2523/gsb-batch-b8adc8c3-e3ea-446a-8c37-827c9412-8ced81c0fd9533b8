/**
 * Markings on the hull of the cargo ship: the ship's name on both sides of the bow, the draft gauges of the bow, amidships and stern (visible on the starboard side, from the dock side), the load line mark amidships,
 * Bulb bow mark, bow push mark, tug push position.
 */
import { box, pose, ring, type PropBuilder } from '../props/kit';
import { onHull, shellPoint } from './cargo-ship-hull';
import { CLEAN, KEEL, NAME, PAINTED_TEXT, deckAt } from './cargo-ship-kit';

/** The ring that stands up and faces +z (attach it to the hull and press ry to turn). */
const hoop = (r: number, t: number) => pose(ring(r, t, 24, 4), { r: [Math.PI / 2, 0, 0] });

const paintMark = (b: PropBuilder, geo: Parameters<PropBuilder['add']>[1]) =>
  b.add('paint_white', geo, [1, 1, 1], CLEAN);

/** The name of the ship on the bow: on the forecastle section of the hull (the forecastle starts from u 106, the word is about 8 m wide, and the entire section falls on the forecastle). */
const NAME_AT = { u: 112, y: 8.3 };

/**
 * Decal affixed to the hull at (u, y), s side: return placement and follow the undulations of the hull curvature (the decal's own x is along the length of the ship, z is the distance from the tangent plane),
 * The two ends of the word follow the hull that is retracted by the bow of the ship and will not hang in the air.
 */
const onHullFold = (u: number, y: number, s: number, off: number) => {
  const { p, ry } = onHull(u, y, s, 0),
    n = [Math.sin(ry), Math.cos(ry)] as const,
    along = -Math.sin(ry);
  return {
    at: { p, r: [0, ry, 0] as const },
    fold: {
      // One fold point every 0.25 m is enough to stick to the hull (default is one column every 2 cm, and there are hundreds of columns in one line)
      breaks: (lo: number, hi: number) =>
        Array.from({ length: Math.ceil((hi - lo) / 0.25) + 1 }, (_, i) =>
          Math.min(hi, lo + i * 0.25),
        ),
      z: (x: number) => {
        const q = shellPoint(u + x * along, y, s);
        return (q[0] - p[0]) * n[0] + (q[2] - p[2]) * n[1] + off;
      },
    },
  };
};

/** A draft scale: a score line every 0.2 m, numbers written in whole meters (even meters), and written from the waterline to 8 m. */
const draftScale = (b: PropBuilder, u: number, s: number) => {
  for (let d = 3; d <= 8.001; d += 0.2) {
    const { p, ry } = onHull(u, KEEL + d, s);
    paintMark(
      b,
      pose(box(Math.round(d * 5) % 5 === 0 ? 0.32 : 0.2, 0.05, 0.01, Infinity), {
        p,
        r: [0, ry, 0],
      }),
    );
  }
  for (const d of [4, 6, 8]) {
    const { p, ry } = onHull(u + 0.35, KEEL + d + 0.05, s);
    b.label(`${d}M`, 0.22, { p, r: [0, ry, 0] }, PAINTED_TEXT);
  }
};

/** Load line mark: a circle with a horizontal line, a set of seasonal load lines on the right, and a deck line above. */
const loadLine = (b: PropBuilder, u: number, s: number) => {
  const summer = KEEL + 6;
  const { p, ry } = onHull(u, summer, s);
  paintMark(b, pose(hoop(0.15, 0.012), { p, r: [0, ry, 0] }));
  paintMark(b, pose(box(0.45, 0.025, 0.01, Infinity), { p, r: [0, ry, 0] }));
  for (const [dy, w] of [
    [0.15, 0.23],
    [0.075, 0.23],
    [0, 0.23],
    [-0.075, 0.23],
    [-0.15, 0.23],
  ] as const) {
    const q = onHull(u + 0.55, summer + dy, s);
    paintMark(b, pose(box(w, 0.025, 0.01, Infinity), { p: q.p, r: [0, q.ry, 0] }));
  }
  const v = onHull(u + 0.42, summer, s);
  paintMark(b, pose(box(0.025, 0.35, 0.01, Infinity), { p: v.p, r: [0, v.ry, 0] }));
  const deck = onHull(u, deckAt(u) - 0.1, s);
  paintMark(b, pose(box(0.3, 0.025, 0.01, Infinity), { p: deck.p, r: [0, deck.ry, 0] }));
};

/** Circle symbol (bulb bow: a vertical line under the circle; bow thrust: a cross inside the circle). */
const circleMark = (b: PropBuilder, u: number, y: number, s: number, cross: boolean) => {
  const { p, ry } = onHull(u, y, s);
  paintMark(b, pose(hoop(0.45, 0.04), { p, r: [0, ry, 0] }));
  if (cross)
    for (const k of [-1, 1])
      paintMark(b, pose(box(0.75, 0.07, 0.01, Infinity), { p, r: [0, ry, (k * Math.PI) / 4] }));
  else {
    const q = onHull(u, y - 0.85, s);
    paintMark(b, pose(box(0.07, 0.8, 0.01, Infinity), { p: q.p, r: [0, q.ry, 0] }));
  }
};

/** Tug pushing position: TUG is written between the two vertical lines. */
const tugMark = (b: PropBuilder, u: number, s: number) => {
  const y = 4.2,
    { p, ry } = onHull(u, y, s);
  b.label('TUG', 0.45, { p, r: [0, ry, 0] }, PAINTED_TEXT);
  for (const du of [-1.1, 1.1]) {
    const q = onHull(u + du, y, s);
    paintMark(b, pose(box(0.12, 2.4, 0.01, Infinity), { p: q.p, r: [0, q.ry, 0] }));
  }
};

/** Markings on the hull. */
export const buildMarks = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    const { at, fold } = onHullFold(NAME_AT.u, NAME_AT.y, s, 0.05);
    b.label(NAME.ship, 1.0, at, { ...PAINTED_TEXT, distress: 0.15 }, fold);
  }
  draftScale(b, 114, -1);
  draftScale(b, 60, -1);
  draftScale(b, 19, -1);
  loadLine(b, 60.8, -1);
  circleMark(b, 115.2, 2.6, -1, false);
  circleMark(b, 110.5, 2.4, -1, true);
  tugMark(b, 33, -1);
  tugMark(b, 90, -1);
};
