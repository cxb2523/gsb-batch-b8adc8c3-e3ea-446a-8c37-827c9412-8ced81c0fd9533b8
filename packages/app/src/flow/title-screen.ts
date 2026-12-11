import { AttractMode } from '../attract-mode.ts';
import type { StartScreen } from '../ui/start-screen.ts';

/** The start screen and the attract-mode demo running behind it: whether
 * the title is the screen in front of the player, and keeping the demo
 * running exactly while it is (and the tab is visible and wide enough). */
export class TitleScreen {
  private readonly attractMode: AttractMode;
  // Starts true: the start screen is the first thing shown.
  private startScreenActive = true;

  constructor(
    readonly startScreen: StartScreen,
    isReducedMotion: () => boolean,
  ) {
    // Attract mode: a silent, self-running bot match filling the title
    // screen as a full-bleed background behind the hero text (see
    // #attract-frame in start-screen.ts/style.css and attract-mode.ts); a
    // scrim in style.css keeps the text over it legible.
    const attractRoot = startScreen.root.querySelector('#attract-root') as HTMLDivElement;
    this.attractMode = new AttractMode(attractRoot, isReducedMotion);
  }

  /** Something else (a match, the replay viewer) takes over the screen. */
  leave(): void {
    this.startScreen.hide();
    this.startScreenActive = false;
    this.attractMode.stop();
  }

  /** Back to the title. */
  enter(): void {
    this.startScreen.show();
    this.startScreenActive = true;
    this.refreshAttractMode();
  }

  refreshAttractMode(): void {
    const supported = !AttractMode.isNarrowViewport();
    this.startScreen.setAttractVisible(supported);
    const shouldRun = this.startScreenActive && !document.hidden && supported;
    if (shouldRun) void this.attractMode.start();
    else this.attractMode.stop();
  }

  /** Attract mode reads the reduced-motion preference only when it
   * (re)spawns a match, not every frame -- force a respawn so flipping
   * that setting while the start screen's demo is already running takes
   * effect immediately instead of on the next match resolution. */
  restartAttractMode(): void {
    this.attractMode.stop();
    this.refreshAttractMode();
  }

  /** Keeps the demo in step with tab visibility and viewport width. Also
   * runs once now, since the start screen is the first thing shown. */
  watchAttractConditions(): void {
    document.addEventListener('visibilitychange', () => this.refreshAttractMode());
    window.addEventListener('resize', () => this.refreshAttractMode());
    this.refreshAttractMode();
  }
}
