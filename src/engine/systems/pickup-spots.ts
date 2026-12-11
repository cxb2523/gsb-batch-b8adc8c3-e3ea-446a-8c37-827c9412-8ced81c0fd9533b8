/**
 * Pickup placement: no three dependency for unit tests.
 * Random cover points, avoiding spawn and extract, spaced apart.
 */

export type PickupKind = 'ammo' | 'med';

export type PickupPoint = { readonly x: number; readonly y: number; readonly z: number };

export type PickupSpot = PickupPoint & { readonly kind: PickupKind };

export type PickupRules = {
  readonly ammo: number;
  readonly med: number;
  /** Minimum horizontal spacing between pickups, meters. */
  readonly spacing: number;
  /** Exclusion circles (spawn, extract). */
  readonly avoid: ReadonlyArray<{ readonly x: number; readonly z: number; readonly r: number }>;
};

/** Shuffle with rand, greedily pick points that satisfy spacing; fewer if cover points run out. Alternate ammo and med. */
export const choosePickupSpots = (
  points: ReadonlyArray<PickupPoint>,
  rules: PickupRules,
  rand: () => number,
): PickupSpot[] => {
  const order = points.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j] ?? 0, order[i] ?? 0];
  }
  const wanted: PickupKind[] = [];
  for (let i = 0; i < Math.max(rules.ammo, rules.med); i += 1) {
    if (i < rules.ammo) wanted.push('ammo');
    if (i < rules.med) wanted.push('med');
  }
  const out: PickupSpot[] = [];
  for (const index of order) {
    const kind = wanted[out.length];
    if (!kind) break;
    const p = points[index];
    if (!p) continue;
    if (rules.avoid.some((a) => Math.hypot(p.x - a.x, p.z - a.z) < a.r)) continue;
    if (out.some((o) => Math.hypot(p.x - o.x, p.z - o.z) < rules.spacing)) continue;
    out.push({ kind, x: p.x, y: p.y, z: p.z });
  }
  return out;
};
