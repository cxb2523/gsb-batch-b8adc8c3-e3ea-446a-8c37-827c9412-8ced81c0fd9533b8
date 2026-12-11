import { WinScreen } from '../ui/win-screen.ts';
import { TimedBrawlEndScreen } from '../ui/timed-brawl-end-screen.ts';
import type { FeedbackPanel } from '../ui/feedback-panel.ts';
import type { MatchSession } from './match-session.ts';
import type { NetStatus } from './net-status.ts';

export interface EndScreens {
  winScreen: WinScreen;
  /** Timed Brawl's own end screen (score standings, not "N of 20"
   * placement language) -- see timed-brawl-end-screen.ts. */
  timedBrawlEndScreen: TimedBrawlEndScreen;
}

export interface Rematch {
  online: (autoContinued: boolean) => void;
  local: () => void;
}

/** Both end screens share one rematch route and one feedback route.
 * Rematch must restart *the mode that was actually being played*, not
 * unconditionally the local two-player harness (that was a real bug:
 * winning/finishing an online match and clicking Rematch silently dropped
 * you into local play). */
export function createEndScreens(
  parent: HTMLElement,
  session: MatchSession,
  feedback: { feedbackPanel: FeedbackPanel; netStatus: NetStatus },
  rematch: Rematch,
): EndScreens {
  const onRematch = (autoContinued?: boolean): void => {
    if (session.lastMatchWasOnline) {
      rematch.online(autoContinued === true);
    } else {
      rematch.local();
    }
  };
  const onOpenFeedback = (result: string): void =>
    feedback.feedbackPanel.show({
      mode: feedback.netStatus.modeName || (session.lastMatchWasOnline ? 'online' : 'local'),
      result,
    });
  return {
    winScreen: new WinScreen(parent, onRematch, onOpenFeedback),
    timedBrawlEndScreen: new TimedBrawlEndScreen(parent, onRematch, onOpenFeedback),
  };
}
