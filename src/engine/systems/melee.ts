/**
 * Melee target selection: no three dependency for easy unit tests.
 * From the eyes, pick the nearest living enemy in a horizontal forward cone.
 */

export type MeleeCandidate = {
  readonly alive: boolean;
  /** Enemy body center (world space). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
};

export type MeleeReach = {
  /** Horizontal distance limit, meters. */
  readonly range: number;
  /** Cosine of the cone half-angle. */
  readonly coneCos: number;
  /** Max target below eyes, meters (still reachable when the hound is on lower ground). */
  readonly below: number;
  /** Max target above eyes, meters. */
  readonly above: number;
};

/** Index of the hit candidate, or −1 if none. `forwardX/Z` need not be normalized. */
export const pickMeleeTarget = (
  candidates: ReadonlyArray<MeleeCandidate>,
  eye: { readonly x: number; readonly y: number; readonly z: number },
  forwardX: number,
  forwardZ: number,
  reach: MeleeReach,
): number => {
  const flat = Math.hypot(forwardX, forwardZ);
  if (flat < 1e-6) return -1;
  const fx = forwardX / flat,
    fz = forwardZ / flat;
  let best = -1,
    bestDist = Infinity;
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!c?.alive) continue;
    const dx = c.x - eye.x,
      dz = c.z - eye.z,
      dist = Math.hypot(dx, dz);
    const dy = c.y - eye.y;
    if (dist > reach.range || dy < -reach.below || dy > reach.above) continue;
    // At point-blank range the forward vector is unreliable — treat as a hit
    if (dist > 0.35 && (dx * fx + dz * fz) / dist < reach.coneCos) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
};
