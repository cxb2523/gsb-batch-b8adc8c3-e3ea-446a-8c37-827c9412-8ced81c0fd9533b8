import type { Match } from '../match.ts';
import type { NetMatch } from '../net-match.ts';
import type { SimMatchAdapter } from '../spectator/sim-adapter.ts';
import type { SpectatorController } from '../spectator/controller.ts';

/** The app's one record of which match currently owns the canvas: the
 * local (offline) Match, the online NetMatch, and the local match's
 * spectator wiring. Shared by the local and online flows, the settings
 * panel and the keyboard shortcuts, so all of them see the same match
 * rather than each holding a copy that could silently go stale. */
export class MatchSession {
  match: Match | null = null;
  netMatch: NetMatch | null = null;
  adapter: SimMatchAdapter | null = null;
  spectator: SpectatorController | null = null;
  // Tracks which mode the most recently finished match was so the shared
  // win screen's "Rematch" button starts another match of the *same* kind
  // instead of always dropping back into the local two-player harness --
  // see the comment in end-screens.ts for the bug this fixes.
  lastMatchWasOnline = false;
  /** performance.now() when the current online match began for this
   * client, or 0 before the first one. Read by the exit-intent prompt. */
  liveMatchBeganAtMs = 0;
  private generation = 0;

  /** Starts a new match generation. Every per-frame loop of an older
   * match sees isCurrent() turn false and stops rescheduling itself. */
  nextGeneration(): number {
    return ++this.generation;
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  /** True while a local match is the one being played -- the panels use
   * this to warn that the match keeps running behind them. */
  isLocalMatchRunning(): boolean {
    return Boolean(this.match && !this.netMatch);
  }

  /** Stops and clears the current online match before another flow takes
   * ownership of the canvas. Clear the reference first so callbacks during
   * teardown cannot make the session look online-active. */
  stopNetMatch(): void {
    const netMatch = this.netMatch;
    this.netMatch = null;
    if (!netMatch) return;
    netMatch.stop();
    netMatch.renderer.destroy();
  }
}
