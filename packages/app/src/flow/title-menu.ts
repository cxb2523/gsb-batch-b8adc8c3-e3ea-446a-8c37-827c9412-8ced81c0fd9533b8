import type { StartScreen } from '../ui/start-screen.ts';
import { fullyOnScreen, postTitleEvent, titleBeaconBody } from '../title-beacon.ts';

/** The "Play online" button, mounted in the start screen's primary-action
 * slot: online play is the game, and local two-player is the side door. It
 * used to be appended to the end of the screen, below the local key
 * bindings and off the bottom of most viewports. */
export function mountOnlineButton(startScreen: StartScreen): HTMLButtonElement {
  const onlineButton = document.createElement('button');
  onlineButton.className = 'btn btn-primary';
  onlineButton.id = 'online-btn';
  onlineButton.textContent = 'Play online';
  (startScreen.root.querySelector('#primary-actions') ?? startScreen.root).appendChild(onlineButton);
  return onlineButton;
}

export interface TitleMenuActions {
  openFeedback: () => void;
  openSettings: () => void;
  openMoves: () => void;
}

/** The start screen's secondary actions: Feedback, Controls and the move
 * reference (repo issue #5), each reachable at any time from the title. */
export function mountTitleMenuButtons(startScreen: StartScreen, actions: TitleMenuActions): void {
  const secondaryActions = startScreen.root.querySelector('#secondary-actions') ?? startScreen.root;

  const feedbackButton = document.createElement('button');
  feedbackButton.className = 'btn btn-plain';
  feedbackButton.id = 'feedback-btn';
  feedbackButton.textContent = 'Feedback';
  feedbackButton.addEventListener('click', actions.openFeedback);
  secondaryActions.appendChild(feedbackButton);

  const settingsButton = document.createElement('button');
  settingsButton.className = 'btn btn-plain';
  settingsButton.id = 'settings-btn';
  settingsButton.textContent = 'Controls';
  settingsButton.addEventListener('click', actions.openSettings);
  secondaryActions.appendChild(settingsButton);

  const movesButton = document.createElement('button');
  movesButton.className = 'btn btn-plain';
  movesButton.id = 'moves-btn';
  movesButton.textContent = 'Move reference';
  movesButton.addEventListener('click', actions.openMoves);
  secondaryActions.appendChild(movesButton);
}

/** Title beacon (title-beacon.ts): measured a second after load so fonts
 * and the attract frame have settled; skipped if the visitor already left
 * the title (join links, a very fast click). Then calls onPlay for every
 * click on the online button. */
export function wireOnlineButton(
  startScreen: StartScreen,
  onlineButton: HTMLButtonElement,
  isTouchActive: () => boolean,
  onPlay: () => void,
): void {
  let titlePlayVisible: boolean | null = null;
  let titlePlaySent = false;
  window.setTimeout(() => {
    if (titlePlayVisible !== null || startScreen.root.classList.contains('hidden')) return;
    titlePlayVisible = fullyOnScreen(onlineButton.getBoundingClientRect(), window.innerHeight);
    postTitleEvent(titleBeaconBody('view', titlePlayVisible, isTouchActive()));
  }, 1000);

  onlineButton.addEventListener('click', () => {
    if (titlePlayVisible === null) {
      // Clicked before the measurement ran: it was on screen.
      titlePlayVisible = true;
      postTitleEvent(titleBeaconBody('view', true, isTouchActive()));
    }
    if (!titlePlaySent) {
      titlePlaySent = true;
      postTitleEvent(titleBeaconBody('play', titlePlayVisible, isTouchActive()));
    }
    onPlay();
  });
}
