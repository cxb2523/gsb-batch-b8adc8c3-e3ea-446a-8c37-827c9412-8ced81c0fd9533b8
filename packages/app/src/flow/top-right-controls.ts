import type { AudioManager } from '@bash-fighter/audio';

/** Every fixed top-right overlay control (sound, and later the in-match
 * Controls/Moves buttons) lives in this one flex row instead of each
 * picking its own hardcoded `right` offset -- hardcoded offsets are what
 * let the Moves button and this mute button land exactly on top of each
 * other before. The row lays its children out left-to-right and wraps
 * if it ever runs out of width, so nothing can collide at any viewport
 * size. Returns the row, with the mute button already in it. */
export function mountTopRightControls(parent: HTMLElement, audio: AudioManager): HTMLDivElement {
  const topRightControls = document.createElement('div');
  topRightControls.id = 'top-right-controls';
  parent.appendChild(topRightControls);

  const muteButton = document.createElement('button');
  muteButton.id = 'mute-btn';
  muteButton.className = 'mute-btn';
  function refreshMuteLabel(): void {
    muteButton.textContent = audio.isMuted ? 'Sound off' : 'Sound on';
    muteButton.dataset.muted = String(audio.isMuted);
  }
  refreshMuteLabel();
  muteButton.addEventListener('click', () => {
    audio.initOnGesture();
    audio.toggleMuted();
    refreshMuteLabel();
  });
  topRightControls.appendChild(muteButton);
  return topRightControls;
}

export interface InMatchButtonActions {
  openFeedback: () => void;
  openSettings: () => void;
  openMoves: () => void;
}

/** The Feedback / Controls / Moves buttons shown in the top-right row only
 * while a match is on screen. They always appear and disappear together,
 * except that a spectator holding no seat gets Controls alone. */
export class InMatchButtons {
  private readonly inMatchFeedbackButton: HTMLButtonElement;
  private readonly inMatchSettingsButton: HTMLButtonElement;
  private readonly inMatchMovesButton: HTMLButtonElement;

  constructor(topRightControls: HTMLElement, touchCapable: boolean, actions: InMatchButtonActions) {
    // The in-match feedback entry point lives in the same wrap-safe row
    // as the mute and Controls/Moves buttons -- see mountTopRightControls
    // for why this row exists at all, and feedback-panel.test.ts for the
    // measured non-overlap proof at 1280x720 and 390px.
    const inMatchFeedbackButton = document.createElement('button');
    inMatchFeedbackButton.id = 'in-match-feedback-btn';
    inMatchFeedbackButton.className = 'in-match-moves-btn feedback-link-btn hidden';
    inMatchFeedbackButton.textContent = 'Feedback';
    inMatchFeedbackButton.addEventListener('click', actions.openFeedback);
    topRightControls.appendChild(inMatchFeedbackButton);

    const inMatchSettingsButton = document.createElement('button');
    inMatchSettingsButton.id = 'in-match-settings-btn';
    inMatchSettingsButton.className = 'in-match-moves-btn hidden';
    // On a touch device the (C)/(M) hints name keys the player has no way
    // to press, so the label is just noise taking up scarce width.
    inMatchSettingsButton.textContent = touchCapable ? 'Controls' : 'Controls (C)';
    inMatchSettingsButton.addEventListener('click', actions.openSettings);
    topRightControls.appendChild(inMatchSettingsButton);

    const inMatchMovesButton = document.createElement('button');
    inMatchMovesButton.id = 'in-match-moves-btn';
    inMatchMovesButton.className = 'in-match-moves-btn hidden';
    inMatchMovesButton.textContent = touchCapable ? 'Moves' : 'Moves (M)';
    inMatchMovesButton.addEventListener('click', actions.openMoves);
    topRightControls.appendChild(inMatchMovesButton);

    this.inMatchFeedbackButton = inMatchFeedbackButton;
    this.inMatchSettingsButton = inMatchSettingsButton;
    this.inMatchMovesButton = inMatchMovesButton;
  }

  showAll(): void {
    this.inMatchMovesButton.classList.remove('hidden');
    this.inMatchSettingsButton.classList.remove('hidden');
    this.inMatchFeedbackButton.classList.remove('hidden');
  }

  hideAll(): void {
    this.inMatchMovesButton.classList.add('hidden');
    this.inMatchSettingsButton.classList.add('hidden');
    this.inMatchFeedbackButton.classList.add('hidden');
  }

  /** A spectator (?watch=CODE, or any pure-spectate seat) holds no fighter:
   * the move reference and feedback nag are prompts aimed at someone
   * playing -- see [[Spectate by link]]. */
  showForSeat(holdingASeat: boolean): void {
    this.inMatchMovesButton.classList.toggle('hidden', !holdingASeat);
    this.inMatchSettingsButton.classList.remove('hidden');
    this.inMatchFeedbackButton.classList.toggle('hidden', !holdingASeat);
  }
}
