import './style.css';
import { StartScreen } from './ui/start-screen.ts';
import { ReplayScreen } from './ui/replay-screen.ts';
import { Hud } from './ui/hud.ts';
import { SpectatorBanner } from './ui/spectator-banner.ts';
import { getMatchesPlayed } from './matches-played.ts';
import { EliminationRatingOffer } from './elimination-rating.ts';
import { EliminationRatingPanel } from './ui/elimination-rating-panel.ts';
import { SpectateChip } from './ui/spectate-chip.ts';
import { StartCountdown } from './ui/start-countdown.ts';
import { MatchIntro } from './ui/match-intro.ts';
import { MatchOverlay } from './ui/match-overlay.ts';
import { ControlsHint } from './ui/controls-hint.ts';
import { AttackHint } from './ui/attack-hint.ts';
import { MoveReferencePanel } from './ui/move-reference-panel.ts';
import { SettingsPanel, codeLabel } from './ui/settings-panel.ts';
import { shouldShowLeavePrompt } from './leave-prompt.ts';
import { mountLeavePrompt } from './ui/leave-prompt-panel.ts';
import { installErrorBuffer } from './error-buffer.ts';
import { installExitIntentPrompt } from './ui/exit-intent-prompt.ts';
import { FeedbackPanel } from './ui/feedback-panel.ts';
import { TouchControls } from './ui/touch-controls.ts';
import { WaitingScreen } from './ui/waiting-screen.ts';
import type { Match } from './match.ts';
import { isTouchCapable, prefersTouchUi } from '@bash-fighter/input';
import { setDevMinFighterPx, setLocalReadoutBottomInset } from '@bash-fighter/render';
import { AudioManager } from '@bash-fighter/audio';
import { MatchSession } from './flow/match-session.ts';
import { unlockAudioOnFirstGesture } from './flow/lobby-music.ts';
import { mountTopRightControls, InMatchButtons } from './flow/top-right-controls.ts';
import { createRendererFailureHandling } from './flow/renderer-failure.ts';
import { PlayerPreferences } from './flow/preferences.ts';
import { TitleScreen } from './flow/title-screen.ts';
import { mountOnlineButton, mountTitleMenuButtons, wireOnlineButton } from './flow/title-menu.ts';
import { NetStatus } from './flow/net-status.ts';
import { createEndScreens } from './flow/end-screens.ts';
import { LocalMatchFlow } from './flow/local-match.ts';
import { OnlineMatchFlow } from './flow/online-match.ts';
import { LOCAL_SLOT } from './flow/match-context.ts';
import { installShortcuts } from './flow/shortcuts.ts';
import { followInviteLink, hostPrivateLobby } from './flow/invite-links.ts';
import { devMinFighterPx } from './flow/url-params.ts';

// App entry: builds every screen and widget once, in DOM order, and wires
// them to the local and online match flows in ./flow/.

const appRoot = document.getElementById('app') as HTMLDivElement;

const canvasRoot = document.createElement('div');
canvasRoot.id = 'canvas-root';
appRoot.appendChild(canvasRoot);

// Developer shortcuts (F3/TAB/O). Hidden from players: a CrazyGames
// reviewer rejected the game on overall quality (2026-11-26) and a
// permanent debug line on every match screen reads as unfinished. Shown
// in dev builds or with ?debug=1; never on touch, where it collided with
// the attack/special button cluster.
const showDebugHint =
  (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) && !isTouchCapable();
if (showDebugHint) {
  const debugHint = document.createElement('div');
  debugHint.className = 'debug-hint';
  debugHint.textContent = 'F3 debug · TAB cycle survivors · O overview';
  appRoot.appendChild(debugHint);
}

const session = new MatchSession();

// One AudioManager for the whole app -- both local Match and NetMatch
// play through it, so the mute control and voice cap are global rather
// than per-match.
const audio = new AudioManager();
unlockAudioOnFirstGesture(audio);

const topRightControls = mountTopRightControls(appRoot, audio);
const hud = new Hud(appRoot);
const spectatorBanner = new SpectatorBanner(appRoot);
const matchOverlay = new MatchOverlay(appRoot);
const rendererFailure = createRendererFailureHandling(matchOverlay);

const spectateChip = new SpectateChip(appRoot, () => void online.begin(true));
const eliminationRatingOffer = new EliminationRatingOffer();
const eliminationRatingPanel = new EliminationRatingPanel(appRoot, () => touchCapable);
const matchIntro = new MatchIntro(appRoot);
const startCountdown = new StartCountdown(appRoot);
const controlsHint = new ControlsHint(appRoot);

const touchControls = new TouchControls(appRoot, setLocalReadoutBottomInset);
// Touch-first devices only; a touchscreen laptop switches on its first touch
// (see the pointerdown listener below).
let touchCapable = prefersTouchUi();

// Test-only hooks: let an automated harness (dispatching real PointerEvents
// at the touch controls) read the live sim state to assert the fighter
// actually moved/acted, rather than merely that a handler fired, and
// assert on the Web Audio graph (context state, active voice count,
// mute/volume) without a human ever listening -- see
// packages/audio/src/index.ts for what's exposed. Only wired up with
// ?bashTest=1 (see packages/input/src/touch.ts), so they never exist for
// real users.
if (new URLSearchParams(window.location.search).get('bashTest') === '1') {
  (window as unknown as { __bashTestMatch?: () => Match | null }).__bashTestMatch = () => session.match;
  (window as unknown as { __bashTestTouch?: () => TouchControls }).__bashTestTouch = () => touchControls;
  (window as unknown as { __bashTestAudio?: () => AudioManager }).__bashTestAudio = () => audio;
}

const startScreen = new StartScreen(
  appRoot,
  () => void local.begin(),
  () => {
    titleScreen.leave();
    replayScreen.show();
  },
  () => hostPrivateLobby(online),
);
if (touchCapable) startScreen.useTouchControls();
const titleScreen = new TitleScreen(startScreen, () => preferences.reducedMotion);

const replayScreen = new ReplayScreen(appRoot, () => titleScreen.enter());

// Online mode is additive: a second button on the same start screen, and a
// small always-visible status line so connection state is never a silent
// blank screen. Local-match mode is untouched and remains the
// offline/dev test harness.
const netStatus = new NetStatus(appRoot);
const waitingScreen = new WaitingScreen(appRoot, touchCapable, () => session.netMatch?.requestStartNow());
const onlineButton = mountOnlineButton(startScreen);

installErrorBuffer();
installExitIntentPrompt({
  playingLive: () => session.netMatch?.isPlayingLive() ?? false,
  matchAgeSec: () => (session.liveMatchBeganAtMs > 0 ? (performance.now() - session.liveMatchBeganAtMs) / 1000 : 0),
  matchIndex: () => getMatchesPlayed(),
  isTouchActive: () => touchCapable,
  standing: () => hud.standing,
});
if (shouldShowLeavePrompt()) {
  mountLeavePrompt(startScreen.root.querySelector('#secondary-actions') ?? onlineButton, () => touchCapable);
}

// Move reference (repo issue #5): reachable from the start screen at any
// time, and from inside a match without ending it.
const movesPanel = new MoveReferencePanel(appRoot);

// Account-free player feedback (2026-09-13, owner directive -- see
// feedback-panel.ts and wiki "Bash Entertainment Overview"). One shared
// panel instance; every entry point just calls .show() with whatever
// context it has.
const feedbackPanel = new FeedbackPanel(appRoot, () => touchCapable);

const preferences = new PlayerPreferences();

const attackHint = new AttackHint(appRoot, touchCapable ? touchControls : null, () =>
  codeLabel(preferences.bindings.p1.attack),
);

const settingsPanel = new SettingsPanel(
  appRoot,
  { ...preferences.bindings, reducedMotion: preferences.reducedMotion, volume: audio.volumeLevel },
  {
    onBindingChange: (slot, binding) => {
      preferences.setBinding(slot, binding);
      // Apply immediately to whichever match is currently in progress, so
      // a rebind takes effect without needing to restart the match.
      session.match?.input.setBinding(slot, binding);
      session.netMatch?.input.setBinding(slot, binding);
      startScreen.updateBindings(preferences.bindings.p1, preferences.bindings.p2);
    },
    onReducedMotionChange: (reduced) => {
      preferences.setReducedMotion(reduced);
      titleScreen.restartAttractMode();
    },
    // Volume slider (repo issue #14): a separate, independently persisted
    // control from mute/unmute -- setting it to 0 sounds identical to
    // muting but doesn't touch the `muted` flag or its own button label.
    onVolumeChange: (volume) => {
      audio.setVolume(volume);
    },
  },
);
startScreen.updateBindings(preferences.bindings.p1, preferences.bindings.p2);

titleScreen.watchAttractConditions();

const openFeedback = (): void => feedbackPanel.show();
const openSettings = (): void => settingsPanel.show(session.isLocalMatchRunning());
const openMoves = (): void => movesPanel.show(undefined, session.isLocalMatchRunning());
mountTitleMenuButtons(startScreen, {
  openFeedback,
  openSettings: () => settingsPanel.show(),
  openMoves: () => movesPanel.show(startScreen.selectedCharacterId),
});
const inMatchButtons = new InMatchButtons(topRightControls, touchCapable, { openFeedback, openSettings, openMoves });
installShortcuts(session, settingsPanel, movesPanel);

wireOnlineButton(startScreen, onlineButton, () => touchCapable, () => void online.begin());

if (!touchCapable && isTouchCapable()) {
  const onFirstTouch = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return;
    window.removeEventListener('pointerdown', onFirstTouch, true);
    touchCapable = true;
    startScreen.useTouchControls();
    session.netMatch?.input.setTouchSource(LOCAL_SLOT, touchControls.source);
  };
  window.addEventListener('pointerdown', onFirstTouch, true);
}

const minFighterPx = devMinFighterPx(location.search);
if (minFighterPx !== null) setDevMinFighterPx(minFighterPx);

const endScreens = createEndScreens(appRoot, session, { feedbackPanel, netStatus }, {
  online: (autoContinued) => void online.begin(true, undefined, false, autoContinued),
  local: () => void local.begin(),
});

const matchContext = {
  session,
  canvasRoot,
  audio,
  hud,
  matchOverlay,
  spectatorBanner,
  titleScreen,
  endScreens,
  inMatchButtons,
  touchControls,
  controlsHint,
  isTouchActive: () => touchCapable,
  preferences,
  rendererFailure,
};
const local = new LocalMatchFlow(matchContext);
const online = new OnlineMatchFlow({
  ...matchContext,
  spectateChip,
  eliminationRatingOffer,
  eliminationRatingPanel,
  matchIntro,
  startCountdown,
  attackHint,
  netStatus,
  waitingScreen,
  feedbackPanel,
});

followInviteLink(location.search, online, netStatus);
