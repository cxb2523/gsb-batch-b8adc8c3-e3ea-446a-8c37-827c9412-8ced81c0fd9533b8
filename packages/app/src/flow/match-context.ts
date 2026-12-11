import type { AudioManager } from '@bash-fighter/audio';
import type { Hud } from '../ui/hud.ts';
import type { MatchOverlay } from '../ui/match-overlay.ts';
import type { SpectatorBanner } from '../ui/spectator-banner.ts';
import type { TouchControls } from '../ui/touch-controls.ts';
import type { ControlsHint } from '../ui/controls-hint.ts';
import type { EndScreens } from './end-screens.ts';
import type { MatchSession } from './match-session.ts';
import type { PlayerPreferences } from './preferences.ts';
import type { RendererFailureHandling } from './renderer-failure.ts';
import type { TitleScreen } from './title-screen.ts';
import type { InMatchButtons } from './top-right-controls.ts';

// This local build has no networking, so "the local player" is just
// whichever slot we choose to watch from. Slot 0 (P1) is the one that,
// when eliminated, triggers the spectator experience — the mechanism is
// the same one a real client will use once matches have real players.
// Touch, when available, always drives this slot, online and local alike.
export const LOCAL_SLOT = 0;

/** What the local and online match flows both drive: the shared screens,
 * widgets and player preferences, all created once by main.ts. */
export interface MatchContext {
  session: MatchSession;
  canvasRoot: HTMLDivElement;
  audio: AudioManager;
  hud: Hud;
  matchOverlay: MatchOverlay;
  spectatorBanner: SpectatorBanner;
  titleScreen: TitleScreen;
  endScreens: EndScreens;
  inMatchButtons: InMatchButtons;
  touchControls: TouchControls;
  controlsHint: ControlsHint;
  /** Read live: a touchscreen laptop switches to touch on its first touch. */
  isTouchActive: () => boolean;
  preferences: PlayerPreferences;
  rendererFailure: RendererFailureHandling;
}
