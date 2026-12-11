/**
 * Mission mutation cards (cf. Deep Rock Galactic warnings / anomalies): with Mutations enabled in settings, each run draws 1–2 warnings and 0–1 anomaly.
 * Each raises the score multiplier. Pure draw/multiplier/score logic lives here; per-card gameplay is applied in game.ts / pickups.ts / audio.ts by id.
 */

export type MutationId = 'swarm' | 'patrol' | 'downpour' | 'glass' | 'scarce';
export type MutationKind = 'warning' | 'anomaly';

export type MutationDef = {
  readonly id: MutationId;
  readonly kind: MutationKind;
  /** Added to the score multiplier. */
  readonly bonus: number;
};

export const MUTATIONS: readonly MutationDef[] = [
  // Seagull swarm: double seagulls in reinforcements, each at −40% HP
  { id: 'swarm', kind: 'warning', bonus: 0.25 },
  // Harbormaster patrol: extra elite hound pair at start, +60% HP
  { id: 'patrol', kind: 'warning', bonus: 0.3 },
  // Downpour: max rain, enemy footsteps at one-third volume
  { id: 'downpour', kind: 'warning', bonus: 0.2 },
  // Glass cannon: 60 HP cap, ×1.4 gun damage
  { id: 'glass', kind: 'anomaly', bonus: 0.35 },
  // Scarce supplies: half starting ammo, double pickup grants
  { id: 'scarce', kind: 'anomaly', bonus: 0.3 },
];

const byId = new Map(MUTATIONS.map((m) => [m.id, m]));

/** Draw 1–2 warnings and 0–1 anomaly (always at least one card); deterministic for a given RNG sequence. */
export const drawMutations = (rand: () => number): MutationId[] => {
  const pick = (kind: MutationKind, count: number): MutationId[] => {
    const pool = MUTATIONS.filter((m) => m.kind === kind).map((m) => m.id);
    const out: MutationId[] = [];
    while (out.length < count && pool.length) {
      const [id] = pool.splice(Math.floor(rand() * pool.length), 1);
      if (id) out.push(id);
    }
    return out;
  };
  return [...pick('warning', rand() < 0.4 ? 1 : 2), ...pick('anomaly', rand() < 0.5 ? 1 : 0)];
};

/** Debug `?mutations=swarm,glass`: keep known ids, dedupe, max 2 warnings and 1 anomaly. */
export const parseMutations = (raw: string | undefined | null): MutationId[] => {
  if (!raw) return [];
  const out: MutationId[] = [];
  for (const part of raw.split(',')) {
    const def = byId.get(part.trim() as MutationId);
    if (!def || out.includes(def.id)) continue;
    if (
      out.filter((id) => byId.get(id)?.kind === def.kind).length >= (def.kind === 'warning' ? 2 : 1)
    )
      continue;
    out.push(def.id);
  }
  return out;
};

export const mutationMultiplier = (ids: readonly MutationId[]): number =>
  1 + ids.reduce((sum, id) => sum + (byId.get(id)?.bonus ?? 0), 0);

export const mutationKind = (id: MutationId): MutationKind => byId.get(id)?.kind ?? 'warning';

/**
 * Score: sum of four grades (0–4) ×150, plus 1 point per second under 600 s, times mutation multiplier.
 * Perfect base 3000 (all S tiers, instant clear).
 */
export const runScore = (gradeSum: number, time: number, multiplier: number): number =>
  Math.round((gradeSum * 150 + Math.max(0, 600 - time)) * multiplier);
