/**
 * Radio chatter cooldowns: no three dependency for unit tests.
 * Each line has its own cooldown (Infinity = once per run); any two chatter lines are at least GAP seconds apart.
 */

export type ChatterKey =
  | 'hit'
  | 'lurcher'
  | 'spotters'
  | 'streak'
  | 'melee'
  | 'ammoLow'
  | 'med'
  | 'ammo'
  | 'idle'
  | 'recovered'
  | 'dead';

/** Per-line cooldown, seconds; Infinity = once per run. */
export const CHATTER_COOLDOWN: Readonly<Record<ChatterKey, number>> = {
  hit: 30,
  lurcher: 35,
  spotters: 45,
  streak: 25,
  melee: 30,
  ammoLow: Infinity,
  med: Infinity,
  ammo: Infinity,
  idle: 90,
  recovered: 60,
  dead: 0,
};

/** Minimum gap between any two chatter lines, seconds; death line is exempt. */
export const CHATTER_GAP = 10;

export const createChatterGate = () => {
  const last = new Map<ChatterKey, number>();
  let lastAny = -Infinity;
  return {
    canSay(key: ChatterKey, now: number): boolean {
      const prev = last.get(key);
      if (prev !== undefined && now - prev < CHATTER_COOLDOWN[key]) return false;
      if (prev !== undefined && CHATTER_COOLDOWN[key] === Infinity) return false;
      return key === 'dead' || now - lastAny >= CHATTER_GAP;
    },
    mark(key: ChatterKey, now: number): void {
      last.set(key, now);
      lastAny = now;
    },
    reset(): void {
      last.clear();
      lastAny = -Infinity;
    },
  };
};
