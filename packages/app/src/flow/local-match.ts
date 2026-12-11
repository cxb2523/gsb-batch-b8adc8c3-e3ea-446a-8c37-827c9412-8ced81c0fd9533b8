import { Match, STAGE_BOUNDS } from '../match.ts';
import { SimMatchAdapter } from '../spectator/sim-adapter.ts';
import { SpectatorController } from '../spectator/controller.ts';
import { isTimedBrawl } from '../timed-brawl.ts';
import { PLACEHOLDER_CHARACTER, resolveCharacterId, ALL_CHARACTERS } from '@bash-fighter/content';
import { type ArenaBounds } from '@bash-fighter/render';
import { pauseLobbyMusic, resumeLobbyMusic } from './lobby-music.ts';
import { hudClockInfo } from './hud-status.ts';
import { localMatchParams } from './url-params.ts';
import { LOCAL_SLOT, type MatchContext } from './match-context.ts';

const STATIC_ARENA: ArenaBounds = {
  minX: STAGE_BOUNDS.blastMinX,
  maxX: STAGE_BOUNDS.blastMaxX,
  minY: STAGE_BOUNDS.blastMinY,
  maxY: STAGE_BOUNDS.blastMaxY,
};

/** This local harness is 2 human-controlled slots, crowd20 or not. */
const LOCAL_HUMAN_SLOT_COUNT = 2;

/** The offline local match: two players on one keyboard (or a ?crowd20=1
 * dev crowd), run entirely client-side, with the spectator camera taking
 * over once P1 is eliminated. */
export class LocalMatchFlow {
  private lastFrameTimeMs: number | null = null;

  constructor(private readonly ctx: MatchContext) {}

  async begin(): Promise<void> {
    const { session, canvasRoot, audio, hud, endScreens, inMatchButtons, touchControls } = this.ctx;
    session.lastMatchWasOnline = false;
    endScreens.winScreen.hide();
    endScreens.timedBrawlEndScreen.hide();
    this.ctx.titleScreen.leave();
    this.ctx.spectatorBanner.hide();
    this.ctx.matchOverlay.hide();
    hud.show();
    inMatchButtons.showAll();
    if (this.ctx.isTouchActive()) touchControls.show();
    this.ctx.controlsHint.maybeShow(this.ctx.isTouchActive());
    const generation = session.nextGeneration();
    this.lastFrameTimeMs = null;

    if (session.match) {
      session.match.stop();
      session.match.renderer.destroy();
      canvasRoot.innerHTML = '';
    }
    session.stopNetMatch();

    pauseLobbyMusic(audio);
    audio.play('match_start');
    // Player 1 (the local slot) gets the chosen character; slot 1 stays the
    // default placeholder -- this local harness is 2 human-controlled slots,
    // not bot-filled, so there is no bot roster to randomize here.
    const params = localMatchParams(location.search, Date.now());
    const localCharacters = params.crowd20
      ? Array.from({ length: 20 }, (_, i) => (ALL_CHARACTERS[i % ALL_CHARACTERS.length] as (typeof ALL_CHARACTERS)[number]).character)
      : [resolveCharacterId(this.ctx.titleScreen.startScreen.selectedCharacterId), PLACEHOLDER_CHARACTER];
    const localMatch: Match = new Match(canvasRoot, localCharacters, params.seed, {
      onMatchOver: (winnerIndex, leaderboard, settings) => {
        hud.hide();
        inMatchButtons.hideAll();
        touchControls.hide();
        audio.play('match_end');
        resumeLobbyMusic(audio);
        if (isTimedBrawl(settings) && leaderboard) {
          const scores = localMatch.currentSnapshots().map((s, slot) => ({ slot, koCount: s.koCount, deathCount: s.deathCount }));
          endScreens.timedBrawlEndScreen.show(winnerIndex, leaderboard, scores, 0, (slot) => localMatch.nameFor(slot));
        } else {
          endScreens.winScreen.autoContinueEnabled = false;
          endScreens.winScreen.show(winnerIndex, 0, (slot) => localMatch.nameFor(slot));
        }
        session.match?.stop();
      },
      transformFrame: (frame) => {
        const currentAdapter = session.adapter;
        const currentSpectator = session.spectator;
        if (!currentAdapter || !currentSpectator) return frame;
        currentAdapter.update();

        const fighters = frame.fighters.map((f, i) => ({ ...f, eliminated: currentAdapter.status(i).eliminated }));

        if (currentAdapter.status(LOCAL_SLOT).eliminated && !currentSpectator.isActive) {
          currentSpectator.activate();
          const status = currentAdapter.status(LOCAL_SLOT);
          this.ctx.spectatorBanner.show(status.placement ?? currentAdapter.fighterCount, currentAdapter.fighterCount);
        }

        if (!currentSpectator.isActive) {
          return { ...frame, fighters, localPlayerIndex: LOCAL_SLOT };
        }

        const now = performance.now();
        const dtSeconds = this.lastFrameTimeMs === null ? 1 / 60 : Math.min(0.1, (now - this.lastFrameTimeMs) / 1000);
        this.lastFrameTimeMs = now;

        const { width, height } = localMatch.renderer.viewSize;
        const arena = currentAdapter.liveArenaBounds() ?? STATIC_ARENA;
        const cameraOverride = currentSpectator.update({
          positions: fighters.map((f) => ({ x: f.x, y: f.y })),
          viewWidth: width,
          viewHeight: height,
          arena,
          dtSeconds,
        });

        return { ...frame, fighters, liveArenaBounds: arena, cameraOverride, localPlayerIndex: LOCAL_SLOT };
      },
      ...this.ctx.rendererFailure.events,
    }, undefined, audio, LOCAL_HUMAN_SLOT_COUNT, params.arenaOverride, params.settingsOverride);
    session.match = localMatch;
    this.ctx.preferences.applyBindings(localMatch.input);
    session.adapter = new SimMatchAdapter(localMatch);
    session.spectator = new SpectatorController(session.adapter, LOCAL_SLOT, {
      centerX: (STATIC_ARENA.minX + STATIC_ARENA.maxX) / 2,
      centerY: (STATIC_ARENA.minY + STATIC_ARENA.maxY) / 2,
      scale: 3,
    });

    if (!(await this.ctx.rendererFailure.initWithTimeout(localMatch.init(canvasRoot), 'local match'))) return;
    if (!session.isCurrent(generation)) {
      // Superseded while init() was pending (#150): same reasoning as
      // OnlineMatchFlow.begin(). The newer begin()'s stop()/destroy() came
      // before init() attached input and built the renderer, so repeat
      // them (both are safe to call twice) and never start the loop.
      localMatch.stop();
      localMatch.renderer.destroy();
      if (session.match === localMatch) session.match = null;
      return;
    }
    localMatch.start();
    // Local two-player harness: touch, if available, always drives slot 0
    // (the local human) same as online mode -- P2 stays keyboard/gamepad
    // only, matching the existing "second local player has no on-screen
    // affordance" state of this dev harness.
    if (this.ctx.isTouchActive()) localMatch.input.setTouchSource(LOCAL_SLOT, touchControls.source);

    const hudTick = (): void => {
      if (!session.isCurrent(generation)) return;
      const match = session.match;
      const adapter = session.adapter;
      if (match && adapter && !match.isOver()) {
        const extras = Array.from({ length: adapter.fighterCount }, (_, i) => {
          const status = adapter.status(i);
          return { eliminated: status.eliminated, placement: status.placement };
        });
        const clock = hudClockInfo(localMatch.getMatchSettings(), localMatch.currentTick);
        hud.update(match.currentSnapshots(), extras, 0, localMatch.displayNames(), clock.timedBrawl, clock.matchInfo);
      }
      requestAnimationFrame(hudTick);
    };
    requestAnimationFrame(hudTick);
  }
}
