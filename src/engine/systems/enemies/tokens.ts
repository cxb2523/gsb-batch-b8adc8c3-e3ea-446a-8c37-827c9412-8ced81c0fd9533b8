/**
 * Fire tokens: only a few enemies shoot at once; others reposition or wait.
 * Simultaneous full-squad fire is unreadable; tokens stagger volleys and alternate types (TOKENS in tuning.ts).
 */
import { TOKENS } from './tuning';

/** Token holder: enemy type and whether it holds a token. */
export interface TokenHolder {
  type: string;
  hasToken: boolean;
}

export const createTokens = (living: () => number, now: () => number) => {
  let held = 0,
    lastGiven = -Infinity,
    lastType = '';
  // Last time each type wanted a token but did not get one
  const wanted: Record<string, number> = {};

  return {
    /** Request a token: true if granted (already holding counts as true). */
    request(e: TokenHolder): boolean {
      if (e.hasToken) return true;
      const t = now(),
        cap = living() > TOKENS.crowdAbove ? TOKENS.crowdMax : TOKENS.max,
        since = t - lastGiven,
        other = e.type === 'spotter' ? 'lurcher' : 'spotter',
        // Same type just fired and the other type is waiting — yield
        yieldTurn =
          lastType === e.type &&
          t - (wanted[other] ?? -Infinity) < TOKENS.alternateWindow &&
          since < TOKENS.gap * TOKENS.alternateSpan;
      if (held >= cap || since < TOKENS.gap || yieldTurn) {
        wanted[e.type] = t;
        return false;
      }
      held += 1;
      lastGiven = t;
      lastType = e.type;
      e.hasToken = true;
      return true;
    },
    /** Return token (burst done, lost sight, death). */
    release(e: TokenHolder) {
      if (!e.hasToken) return;
      e.hasToken = false;
      held = Math.max(0, held - 1);
    },
    clear() {
      held = 0;
    },
    get held() {
      return held;
    },
  };
};
