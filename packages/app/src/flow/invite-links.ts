import { sanitiseJoinCode } from '@bash-fighter/net';
import { clearStoredResumeToken } from '../net-match.ts';
import { generateJoinCode } from '../join-link.ts';
import type { NetStatus } from './net-status.ts';
import type { OnlineMatchFlow } from './online-match.ts';

/** "Play with friends": host a private coded lobby. */
export function hostPrivateLobby(online: OnlineMatchFlow): void {
  const code = generateJoinCode();
  clearStoredResumeToken();
  // Put the code in the address bar too, so the host's own URL is a
  // working invite link: reloading rejoins the same lobby, and copying
  // straight out of the address bar works as well as the Copy button.
  history.replaceState(null, '', `${location.pathname}?join=${code}${location.hash}`);
  void online.begin(false, code);
}

/** Starts straight into an online match when the page was opened from a
 * ?join= or ?watch= link; does nothing otherwise. */
export function followInviteLink(search: string, online: OnlineMatchFlow, netStatus: NetStatus): void {
  const params = new URLSearchParams(search);
  // Shareable lobby links: a friend's ?join=CODE URL should drop them
  // straight into the lobby, with no extra click, same as pasting a real
  // invite link ever should. A malformed code (edited by hand, truncated
  // by a chat client) still starts an online match -- just an ordinary
  // public one -- rather than showing an error for a link that mostly
  // worked. See sanitiseJoinCode in packages/net/src/protocol.ts.
  const rawJoin = params.get('join');
  if (rawJoin !== null) {
    const sanitised = sanitiseJoinCode(rawJoin);
    if (!sanitised) {
      netStatus.set('connecting', "That link's code wasn't valid — joining the next public match");
    }
    clearStoredResumeToken();
    void online.begin(false, sanitised);
  }

  // Spectate by link (see [[Spectate by link]], design section 1):
  // ?watch=CODE never takes a seat -- the server is told this is a pure
  // spectate hello (NetMatch's spectateRequest), so it either attaches to
  // the named coded match or, if the code is unknown/its match has ended,
  // falls back to the current public match with a one-line status
  // message (see the onJoinCode handler in online-match.ts). Also clears
  // any stored resume token first, same as ?join=, so a stale seat can
  // never hijack a watch link into taking over a real fighter slot
  // instead of spectating. A malformed code still starts spectating -- of
  // the current public match -- rather than erroring.
  const rawWatch = params.get('watch');
  if (rawWatch !== null) {
    const sanitised = sanitiseJoinCode(rawWatch);
    clearStoredResumeToken();
    void online.begin(false, sanitised, true);
  }
}
