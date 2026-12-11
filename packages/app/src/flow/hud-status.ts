import { type MatchSettings } from '@bash-fighter/sim';
import { isTimedBrawl, formatClock, ticksRemaining } from '../timed-brawl.ts';
import type { HudMatchInfo, HudTimedBrawlInfo } from '../ui/hud.ts';

export interface HudClockInfo {
  timedBrawl: HudTimedBrawlInfo | undefined;
  matchInfo: HudMatchInfo | undefined;
}

/** The clock/mode arguments to Hud.update(), shared by the local and online
 * HUD loops: Timed Brawl counts down what is left, every other mode shows
 * time elapsed. Settings are null for an online match before the server has
 * sent them, which leaves both blocks off. */
export function hudClockInfo(settings: MatchSettings | null, currentTick: number): HudClockInfo {
  if (!settings) return { timedBrawl: undefined, matchInfo: undefined };
  if (isTimedBrawl(settings)) {
    const clockText = formatClock(ticksRemaining(currentTick, settings));
    return { timedBrawl: { clockText }, matchInfo: { winCondition: settings.winCondition, clockText } };
  }
  return { timedBrawl: undefined, matchInfo: { winCondition: settings.winCondition, clockText: formatClock(currentTick) } };
}
