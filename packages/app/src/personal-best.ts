// Personal best Timed Brawl KO count, kept in localStorage.
export const BEST_KEY = 'bash-fighter:best-timed-kos';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** `window.localStorage` when it is readable, else null: a `node --test`
 *  run has no `window`, and blocked-storage browsers throw on the getter
 *  itself (before any call), so the read has to happen behind a guard. */
export function safeLocalStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readBest(storage: StorageLike | null): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BEST_KEY);
    if (raw === null || !/^\d+$/.test(raw)) return null;
    return Number(raw);
  } catch {
    return null;
  }
}

export interface BestResult {
  kos: number;
  best: number;
  isNew: boolean;
}

/** Stores kos if it beats the stored best (0 never counts) and reports the outcome. */
export function recordKos(storage: StorageLike | null, kos: number): BestResult {
  if (!storage) return { kos, best: 0, isNew: false };
  const prev = readBest(storage) ?? 0;
  if (kos <= prev) return { kos, best: prev, isNew: false };
  try {
    storage.setItem(BEST_KEY, String(kos));
  } catch {
    /* storage unavailable: still report it */
  }
  return { kos, best: kos, isNew: true };
}

/** The "Next: beat N KOs" goal line, or '' when there is no best yet. */
export function nextGoalLine(storage: StorageLike | null): string {
  const best = readBest(storage);
  return best === null || best < 1 ? '' : `Next: beat ${best} ${best === 1 ? 'KO' : 'KOs'}`;
}

export function standingScoreLabel(kos: number, falls: number): string {
  return `${kos} ${kos === 1 ? 'KO' : 'KOs'} · ${falls} ${falls === 1 ? 'fall' : 'falls'}`;
}

export const ZERO_KO_TIP = 'Tip: attack with F (or the attack button on touch) and knock rivals off the stage to score.';
