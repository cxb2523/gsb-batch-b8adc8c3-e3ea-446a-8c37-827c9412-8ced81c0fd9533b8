import type { ConnectionState } from '../net-match.ts';

const STATE_LABEL: Record<ConnectionState, string> = {
  connecting: 'Connecting…',
  waiting: 'Waiting for players…',
  'in-match': 'In match',
  spectating: 'Spectating',
  'match-complete': 'Match complete',
  disconnected: 'Disconnected',
  reconnecting: 'Reconnecting…',
  error: 'Connection error',
  outdated: 'Out of date',
};

/** Online mode's small always-visible status line, so connection state is
 * never a silent blank screen, plus the lobby's mode line. */
export class NetStatus {
  private readonly statusLine: HTMLDivElement;
  private readonly netModeLine: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.statusLine = document.createElement('div');
    this.statusLine.id = 'net-status';
    this.statusLine.className = 'hidden';
    parent.appendChild(this.statusLine);

    // Mode line (2026-09-11, Timed Brawl mode rotation): shown alongside the
    // waiting-lobby status so a player knows which mode they are about to
    // play before it matters -- see server/src/mode-rotation.ts's
    // modeDisplayName, whose plain-language text (never the internal
    // 'timedKO'/'battleRoyale' identifier) is broadcast in LobbyMessage.modeName
    // and rendered here verbatim.
    this.netModeLine = document.createElement('div');
    this.netModeLine.id = 'net-mode-line';
    this.netModeLine.className = 'hidden';
    parent.appendChild(this.netModeLine);
  }

  set(state: ConnectionState, detail?: string): void {
    this.statusLine.classList.remove('hidden');
    this.statusLine.textContent = detail ? `${STATE_LABEL[state]} — ${detail}` : STATE_LABEL[state];
    this.statusLine.dataset.state = state;
  }

  showMode(modeName: string | undefined): void {
    if (modeName) {
      this.netModeLine.textContent = modeName;
      this.netModeLine.classList.remove('hidden');
    } else {
      this.netModeLine.classList.add('hidden');
    }
  }

  hideMode(): void {
    this.netModeLine.classList.add('hidden');
  }

  /** The last lobby's mode name ('' before any), for feedback context. */
  get modeName(): string {
    return this.netModeLine.textContent ?? '';
  }
}
