import { Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { atKey, clamp, createRng, damp, readDefined, saturate, smoothstep } from '../core/prelude';
import { dailySeed, isDailyDate } from './daily';
import { createRunFacts } from './run-facts';
import { AI_EVAL_PATROL, aiEvalFocus, isAiEval } from './ai-eval-mode';
import { holdSpawns, initialDirector, stepDirector, type DirectorState } from './director';
import { affixesFor, applyElite, eliteChance, rollElite } from './elites';
import {
  evaluateChallenges,
  loadChallengeState,
  saveChallengeState,
  unlockedLoadout,
  type ChallengeId,
  type LoadoutId,
} from './challenges';
import { EMP, GRENADE } from './grenades';
import { getLocale, onLocaleChange, translate } from '../../i18n';
import { trackEvent } from '../../analytics';
import { missionFlowDefaults } from './mission-flow';
import {
  hudRadioCopy,
  hudRadioLines,
  hudCompassPoints,
  mTitleMain,
  hudLoadSettings,
  levelKey,
} from './hud';
import { wantInteract, wantPause, wantResume } from './game-intent';
import { runVariations } from '../core/run-variations';
import { applyRun, recordKey, recordRun, type RecordOutcome } from './records';
import { gradeRun, type RunGrades } from './grading';
import {
  drawMutations,
  mutationMultiplier,
  parseMutations,
  runScore,
  type MutationId,
} from './mutations';
import { handfeel, patchHandfeel } from './handfeel';
import { createMastFight } from './finale';
import { DEFAULT_LEVEL_ID, mergeMissionFlow } from '../world/levels';
import { log } from '../core/log';
import {
  DIRECTOR_NEAR_M,
  DOWNPOUR_STEP_GAIN,
  EXTRA_MAG_ROUNDS,
  GLASS_DAMAGE,
  GLASS_HEALTH,
  GRIP_SPREAD,
  MED_POUCH_HEALTH,
  PATROL_ELITES,
  SPAWN_MAX_DIST,
  SWARM_SPOTTER_HP,
  type GameHost,
  type GameLevel,
  type GamePost,
  type RelayObj,
  type RunRelay,
} from './game/types';
import {
  bestInfo as formatBestInfo,
  debriefTakeaway,
  gradeLetters,
  mutationNames,
  ratingLabel,
  scoreInfo,
} from './game/debrief';
import { createOrdnanceController } from './game/ordnance';

function createGame(raw: GameContext) {
  const ctx = raw as unknown as GameHost;
  const post: GamePost = (ctx.render && ctx.render.post) ?? {},
    baseSaturation = typeof post.saturation === 'number' ? post.saturation : 1,
    player = ctx.player,
    level = ctx.level,
    hud = ctx.hud,
    // The original value of the mutated card will be restored at the same time as the original value of the original.
    baseMaxHealth = ctx.player.maxHealth,
    baseRain = ctx.ground?.rainLevel ?? 0.6,
    input = ctx.input,
    callOptional = (
      target: object | null | undefined,
      methodName: string,
      ...callArgs: unknown[]
    ): unknown => {
      try {
        if (target) {
          const fn = (target as Record<string, unknown>)[methodName];
          if (typeof fn === 'function') {
            return (fn as (...args: unknown[]) => unknown).apply(target, callArgs);
          }
        }
      } catch (error: unknown) {
        log.error(`[game] ${methodName} threw`, error);
      }
      return undefined;
    },
    menus = mTitleMain(ctx as unknown as Parameters<typeof mTitleMain>[0], {
      deploy(): void {
        try {
          callOptional(ctx.audio, 'resume');
        } catch {
          /* audio unlock is best-effort */
        }
        try {
          input.requestLock();
        } catch {
          /* pointer lock may be unavailable in some browsers */
        }
        startRun({});
      },
      resume(): void {
        resumeGame(true);
      },
      restart(): void {
        callOptional(ctx.audio, 'resume');
        input.requestLock();
        run.retries += 1;
        startRun({ quick: true, keepRetries: true });
      },
      retry(): void {
        callOptional(ctx.audio, 'resume');
        input.requestLock();
        run.retries += 1;
        startRun({ quick: true, keepRetries: true });
      },
      redeploy(): void {
        callOptional(ctx.audio, 'resume');
        input.requestLock();
        startRun({ quick: true });
      },
    });
  menus.applySettings();
  const run: {
    time: number;
    retries: number;
    relays: RunRelay[];
    cut: number;
    allCut: boolean;
    queue: { type: string; pos: Vector3; at: number; tries?: number }[];
    waveHot: number;
    alertT: number;
    /** Repeated numbers cut without triggering the alarm (a "hidden" rating).*/
    quietRelays: number;
    /** The sum of the injuries suffered in this attempt (a rating of "injury").*/
    damage: number;
    pursuitT: number;
    pursuitLeft: number;
    contactSaid: boolean;
    lowSaid: boolean;
    extractHint: number;
    boarding: boolean;
    boardT: number;
    boardSaid: boolean;
    /** Sites: In progress, number of seconds already/105, number of waves that have been pressed during the stakes, cooling out of the circle.*/
    holding: boolean;
    holdT: number;
    holdWaves: number;
    holdHint: number;
    holdHalf: boolean;
    /** Finally: the time of evacuation has come to the point Reporting the lack of access to the boat. (Death pages differ).*/
    escapeFailed: boolean;
    intensity: number;
    used: Map<object, number>;
  } = {
    time: 0,
    retries: 0,
    relays: [],
    cut: 0,
    allCut: false,
    queue: [],
    waveHot: 0,
    alertT: 0,
    quietRelays: 0,
    damage: 0,
    pursuitT: 0,
    pursuitLeft: 0,
    contactSaid: false,
    lowSaid: false,
    extractHint: 0,
    boarding: false,
    boardT: 0,
    boardSaid: false,
    holding: false,
    holdT: 0,
    holdWaves: 0,
    holdHint: 0,
    holdHalf: false,
    escapeFailed: false,
    intensity: 0.15,
    used: new Map<object, number>(),
  };
  const missionFlow = (): typeof missionFlowDefaults =>
    mergeMissionFlow(missionFlowDefaults, level.mission) as typeof missionFlowDefaults;
  const sayRadio = (
    line: { text: string; fallbackText: string },
    secs: number,
    mood: 'briefing' | 'tactical' | 'urgent' | 'fatal' = 'tactical',
  ): void => {
    hud.radio?.(line.text, secs, { fallbackText: line.fallbackText, mood });
  };
  const mastMarkerPos = level.mast ? level.mast.pos.clone().setY(7) : null;
  const mastFight = level.mast
    ? createMastFight(level.mast, {
        lineOfSight: (from, to) => ctx.physics.lineOfSight(from, to),
        onSpotted(): void {
          run.alertT = Math.max(run.alertT, 8);
          hud.warn?.(translate('ui.mastSpotted'), 2.6);
        },
        callSpotter(pos): void {
          run.queue.push({ type: 'spotter', pos, at: run.time + 0.6 });
          run.waveHot = Math.max(run.waveHot, 12);
        },
        onCore(left, pos): void {
          const total = level.mast?.cores.length ?? 3;
          callOptional(ctx.fx, 'explosion', pos, 0.9);
          player.addShake(0.22);
          hud.setRelays?.(total - left, total, 'ui.hudCores');
          if (left > 0) {
            sayRadio(hudRadioCopy(left === 1 ? 'ui.radioCore1' : 'ui.radioCore0'), 3);
            queueWave(run.cut - 1 + (total - left));
            hud.setObjective(objectiveText());
          }
        },
        onDown(): void {
          callOptional(ctx.enemies, 'alert', player.pos, 500);
          finishObjectives();
          hud.setTimer?.(level.mast?.escapeSeconds ?? null);
          hud.setObjective(objectiveText());
          refreshMarkers();
        },
        onTimeout(): void {
          run.escapeFailed = true;
          hud.setTimer?.(null);
          if (!player.invulnerable) {
            (player as unknown as { damage(amount: number, point: Vector3): void }).damage(
              player.maxHealth * 10,
              player.pos,
            );
          }
        },
      })
    : null;
  ctx.targets = mastFight ? { raycast: mastFight.raycast } : null;
  let stateTime = 0,
    introDuration = missionFlow().introSeconds,
    locationCardShown = false,
    introRadioSaid = false,
    pauseInputDelay = 0,
    hadLock = false,
    lastLookMode = '',
    lockHintTimer = 0.8,
    lastDebrief: {
      time: number;
      accuracy: number | null;
      kills: number;
      retries: number;
      tier: number;
      record: RecordOutcome;
      grades: RunGrades;
      challenges: { done: ChallengeId[]; unlocked: LoadoutId[]; total: number };
      score: number;
      multiplier: number;
      mutations: MutationId[];
      /** Pressure slots for recording results; the settlement page displays it and no longer reads the current/7/. Decreases*/
      pressure: string;
    } | null = null;
  /** UTC date for one round a day; normally nuld.*/
  const dailyRun = isDailyDate(ctx.params['daily']) ? ctx.params['daily'] : null;
  /** Evaluation stations: closed director reinforcements, starting only with focused enemies (scripts/ai-eval.mjs).*/
  const aiEval = isAiEval(ctx.params),
    aiFocus = aiEvalFocus(ctx.params);
  /** Take one score. The director's office should not be recorded.*/
  const saveRun: typeof recordRun = aiEval ? (key, r) => applyRun({}, key, r).outcome : recordRun;
  // It's a challenge.
  const runFacts = createRunFacts(
    ctx.events,
    () => run.time,
    () => ctx.weapon?.fireMode,
  );
  /** Howitzer in flight.*/
  const { launchGrenade, updateGrenades, throwEmp, clearGrenades } = createOrdnanceController(
    ctx,
    player,
  );
  /** AI director (director.ts) and per-frame damage/kill tallies. */
  let director: DirectorState = initialDirector(),
    directorDamage = 0,
    directorKills = 0,
    lastRain = -1;
  ctx.events.on(GameEvents.EnemyKilled, (): void => {
    if (game.state === 'playing') {
      directorKills += 1;
    }
  });
  let mutations: MutationId[] = [],
    /** Stable grips are dressed, and the ex-dispersion; Null = not.*/
    gripSpreadBefore: { hip: number; ads: number } | null = null,
    /** Start-up equipment Designation Stakeholders*/
    runGear: LoadoutId[] = [],
    /** When the glass cannon went off, it was shot before it went off; null = not.*/
    glassDamageBefore: number | null = null,
    downpourOn = false;
  const scratchPos = new Vector3(),
    scratchLook = new Vector3(),
    levelObjectives = () => (level && level.objectives) ?? [],
    game = {
      state: 'title' as string,
      get flow() {
        return missionFlow();
      },
      run: run,
      /** State of the final mast (no final level is nulla), probe reading.*/
      mast: mastFight,
      menus: menus,
      start(options: { skipIntro?: boolean; quick?: boolean } = {}): void {
        startRun({
          ...(options.skipIntro !== undefined ? { skipIntro: options.skipIntro } : {}),
          ...(options.quick !== undefined ? { quick: options.quick } : {}),
        });
      },
      pause(): void {
        pauseGame();
      },
      resume(): void {
        resumeGame(false);
      },
      update: updateGame,
      debugCut(): void {
        const relay = run.relays.find((candidate): boolean => !candidate.cut);
        if (relay) {
          completeRelay(relay);
        }
      },
    };
  const setGameState = function setGameState(next: string): void {
    const prevState = game.state;
    if (next !== prevState) {
      game.state = next;
      stateTime = 0;
      // Dead, evacuated, heading back: no more IDEAs in the air and clears it before freezing Welcoming.
      if (next === 'dead' || next === 'complete' || next === 'title') {
        clearGrenades();
      }
      // Back to the title image:◦ all the mutations of this game are removed.
      // Back to the headline: The rain returns to the XVIII weather.
      if (next === 'title' && !hasMutation('downpour')) {
        callOptional(ctx.ground, 'setRain', baseRain);
        lastRain = -1;
      }
      if (next === 'title' && mutations.length) {
        mutations = [];
        ctx.mutations = { ids: mutations };
        applyMutations();
        menus.setMutations('');
      }
      ctx.events.emit(GameEvents.GameState, { state: next, prev: prevState });
    }
  };
  const titlePath: { pos: Vector3[]; look: Vector3[]; len: number; t: number } = {
    pos: [],
    look: [],
    len: 1,
    t: 0,
  };
  const buildCinematicPath = function buildCinematicPath(): void {
    const nodes = (level && level.cinematicPath) ?? [];
    titlePath.pos = nodes.map(
      (node): Vector3 => new Vector3(node.pos[0] ?? 0, node.pos[1] ?? 0, node.pos[2] ?? 0),
    );
    titlePath.look = nodes.map(
      (node): Vector3 => new Vector3(node.look[0] ?? 0, node.look[1] ?? 0, node.look[2] ?? 0),
    );
    if (titlePath.pos.length < 2) {
      const startPos = (level && level.playerStart && level.playerStart.pos) ?? new Vector3();
      titlePath.pos = [
        new Vector3(startPos.x, 2.2, startPos.z),
        new Vector3(startPos.x + 8, 2, startPos.z),
      ];
      titlePath.look = [
        new Vector3(startPos.x + 30, 2.5, startPos.z - 2),
        new Vector3(startPos.x + 40, 3, startPos.z - 2),
      ];
    }
    let totalLength = 0;
    for (let pointIndex = 1; pointIndex < titlePath.pos.length; pointIndex += 1) {
      const curr = titlePath.pos[pointIndex];
      const prev = titlePath.pos[pointIndex - 1];
      if (curr && prev) {
        totalLength += curr.distanceTo(prev);
      }
    }
    titlePath.len = Math.max(totalLength, 4);
  };
  const sampleCatmull = function sampleCatmull(
    pts: Vector3[],
    progress: number,
    out: Vector3,
  ): Vector3 {
    const lastIndex = pts.length - 1,
      scaled = clamp(progress, 0, 1) * lastIndex,
      segment = Math.min(lastIndex - 1, Math.floor(scaled)),
      local = scaled - segment,
      p0 = pts[Math.max(0, segment - 1)],
      p1 = pts[segment],
      p2 = pts[segment + 1],
      p3 = pts[Math.min(lastIndex, segment + 2)],
      localSquared = local * local,
      localCubed = localSquared * local,
      catmullRom = (v0: number, v1: number, v2: number, v3: number): number =>
        0.5 *
        (2 * v1 +
          (-v0 + v2) * local +
          (2 * v0 - 5 * v1 + 4 * v2 - v3) * localSquared +
          (-v0 + 3 * v1 - 3 * v2 + v3) * localCubed);
    if (!p0 || !p1 || !p2 || !p3) {
      return out;
    }
    return out.set(
      catmullRom(p0.x, p1.x, p2.x, p3.x),
      catmullRom(p0.y, p1.y, p2.y, p3.y),
      catmullRom(p0.z, p1.z, p2.z, p3.z),
    );
  };
  const updateTitleCam = function updateTitleCam(dt: number): void {
    const loopSeconds = Math.max(26, titlePath.len / missionFlow().titleSpeed);
    titlePath.t += dt;
    if (titlePath.t >= loopSeconds) {
      titlePath.t = 0;
    }
    const phase = titlePath.t / loopSeconds,
      easedPhase = phase * phase * (3 - 2 * phase) * 0.25 + phase * 0.75,
      camera = ctx.camera,
      now = ctx.time.t;
    sampleCatmull(titlePath.pos, easedPhase, scratchPos);
    sampleCatmull(titlePath.look, easedPhase, scratchLook);
    scratchPos.x += Math.sin(now * 0.31) * 0.05;
    scratchPos.y += Math.sin(now * 0.43 + 1.7) * 0.035;
    scratchPos.z += Math.sin(now * 0.27 + 0.6) * 0.05;
    scratchLook.y += Math.sin(now * 0.19) * 0.12;
    scratchLook.x += Math.sin(now * 0.13 + 2) * 0.2;
    camera.position.copy(scratchPos);
    camera.lookAt(scratchLook);
    camera.rotation.z += Math.sin(now * 0.21) * 0.006;
    if (!ctx.params.fov && Math.abs(camera.fov - missionFlow().titleFov) > 0.01) {
      camera.fov = missionFlow().titleFov;
      camera.updateProjectionMatrix();
    }
    post.fade = Math.max(
      1 - smoothstep(0, 1.8, titlePath.t),
      smoothstep(loopSeconds - 1.6, loopSeconds, titlePath.t),
    );
  };
  const resetRun = function resetRun(): void {
    callOptional(ctx.enemies, 'clear');
    callOptional(ctx.fx, 'clear');
    callOptional(ctx.combat, 'reset');
    callOptional(ctx.weapon, 'reset');
    callOptional(ctx.pickups, 'reset');
    run.time = 0;
    run.cut = 0;
    run.allCut = false;
    run.queue.length = 0;
    run.waveHot = 0;
    run.alertT = 0;
    run.quietRelays = 0;
    run.damage = 0;
    run.pursuitT = 0;
    run.pursuitLeft = 0;
    run.contactSaid = false;
    run.lowSaid = false;
    run.extractHint = 0;
    run.boarding = false;
    run.boardT = 0;
    run.boardSaid = false;
    run.holding = false;
    run.holdT = 0;
    run.holdWaves = 0;
    run.holdHint = 0;
    run.holdHalf = false;
    hud.setZone?.(null);
    run.escapeFailed = false;
    mastFight?.reset();
    hud.setTimer?.(null);
    if (level.hold) {
      level.hold.gate.userData.charge = 0;
      level.hold.gate.userData.setState?.('locked');
    }
    run.used.clear();
    run.relays = levelObjectives().map((objective, objectiveIndex) => {
      const shortLabel = (
        /([a-z0-9])$/i.exec(objective.id || '') ?? [0, String.fromCharCode(65 + objectiveIndex)]
      )[1].toUpperCase();
      return (
        setRelayVisual(objective, 'live'),
        {
          o: objective,
          id: objective.id || `relay_${objectiveIndex}`,
          short: shortLabel,
          t: 0,
          cut: false,
          cutting: false,
        }
      );
    });
    applyMutations();
    runFacts.reset();
    director = initialDirector();
    directorDamage = directorKills = 0;
    lastRain = -1;
    const gear = runGear;
    // First aid kit: life cap +20 (after mutation plus 80 for glass cannon)
    if (gear.includes('med_pouch')) {
      player.maxHealth += MED_POUCH_HEALTH;
    }
    applyGrip(gear.includes('steady_grip'));
    clearGrenades();
    if (ctx.loadout) {
      ctx.loadout.grenades = ctx.loadout.launcher ? GRENADE.rounds : 0;
      // Everyone's got it. No unlocks.
      ctx.loadout.emps = EMP.count;
    }
    player.reset(level.playerStart);
    if (hud.reset) {
      hud.reset();
    }
    // Supply shortfall: halved start-up response (weapon.reset has returned to full before)
    if (ctx.weapon && hasMutation('scarce')) {
      ctx.weapon.reserve = Math.floor((ctx.weapon.reserve ?? 0) / 2);
    }
    // Bring an extra Magazine40).
    if (ctx.weapon && gear.includes('extra_mag')) {
      ctx.weapon.reserve = (ctx.weapon.reserve ?? 0) + EXTRA_MAG_ROUNDS;
    }
    post.saturation = baseSaturation;
    post.flash = 0;
    refreshMarkers();
    if (hud.setRelays) {
      hud.setRelays(0, run.relays.length);
    }
    spawnPatrols();
  };
  function setRelayVisual(relay: RelayObj, state: string): void {
    try {
      const userData = relay && relay.object && relay.object.userData;
      if (userData && typeof userData.setState === 'function') {
        userData.setState(state);
      }
    } catch (error: unknown) {
      log.error('[game] relay setState threw', error);
    }
  }
  function refreshMarkers(): void {
    if (!hud.setMarkers) {
      return;
    }
    const markers = run.relays
      .filter((relay): boolean => !relay.cut)
      .map((relay) => ({
        id: relay.id,
        short: relay.short,
        label: relay.o.label || translate(levelKey('ui.relayLabel'), { short: relay.short }),
        pos: relay.o.pos,
        kind: 'relay',
      }));
    if (run.holding && level.hold) {
      markers.push({
        id: 'hold',
        short: 'H',
        label: translate(levelKey('ui.holdLabel')),
        pos: level.hold.pos,
        kind: 'relay',
      });
    }
    if (mastFight?.state.phase === 'fight' && mastMarkerPos) {
      markers.push({
        id: 'mast',
        short: 'M',
        label: translate('ui.mastLabel'),
        pos: mastMarkerPos,
        kind: 'relay',
      });
    }
    if (run.allCut && level.extraction) {
      markers.push({
        id: 'extract',
        short: 'EX',
        label: translate(levelKey('ui.boat')),
        pos: level.extraction.pos,
        kind: 'extract',
      });
    }
    hud.setMarkers(markers);
  }
  function startRun({
    skipIntro = false,
    quick = false,
    keepRetries = false,
  }: { skipIntro?: boolean; quick?: boolean; keepRetries?: boolean } = {}): void {
    if (!keepRetries) {
      run.retries = 0;
      // It's a new game to retweet the mutation cards; it's a new game to use.
      // One round per day: the cards are also determined by the date (separate random sequence is the same for each deployment); the switch is set on a regular basis
      mutations = dailyRun
        ? drawMutations(createRng(dailySeed(dailyRun) + 1))
        : ctx.params['mutations']
          ? parseMutations(ctx.params['mutations'])
          : hudLoadSettings().mutations
            ? drawMutations(() => ctx.rng())
            : [];
      ctx.mutations = { ids: mutations };
      menus.setMutations(mutationNames(mutations));
      // The equipment is set at the time of deployment, and it's no change at all.
      runGear = equippedLoadout();
      // Rifles modified: Commbat, Waapon, Hud read from tx.loadout
      ctx.loadout = {
        suppressor: runGear.includes('suppressor'),
        ap: runGear.includes('ap_rounds'),
        launcher: runGear.includes('launcher'),
        grenades: 0,
        emps: 0,
      };
    }
    menus.show('none');
    menus.locationCard(false);
    callOptional(ctx.audio, 'setPaused', false);
    resetRun();
    callOptional(ctx.weapon, 'setVisible', true);
    hadLock = false;
    if (skipIntro) {
      post.fade = 0;
      enterPlaying();
      return;
    }
    introDuration = quick ? missionFlow().retryIntroSeconds : missionFlow().introSeconds;
    locationCardShown = quick;
    introRadioSaid = quick;
    player.enabled = false;
    if (input.setGameplay) {
      input.setGameplay(false);
    }
    hud.show(false);
    post.fade = 1;
    callOptional(ctx.audio, 'setIntensity', 0.15);
    trackEvent('mission_deploy', { mission: level.id ?? 'default', retry: quick });
    setGameState('intro');
  }
  onLocaleChange((): void => {
    menus.setMutations(mutationNames(mutations));
    if (game.state === 'playing' || game.state === 'intro') {
      hud.setObjective(objectiveText());
      refreshMarkers();
    }
    if (game.state === 'paused') {
      syncLookMode(true);
    }
    if (game.state === 'complete' && lastDebrief !== null) {
      menus.setDebrief({
        time: lastDebrief.time,
        accuracy: lastDebrief.accuracy,
        kills: lastDebrief.kills,
        retries: lastDebrief.retries,
        rating: ratingLabel(lastDebrief.tier),
        take: debriefTakeaway(lastDebrief.tier, lastDebrief.retries),
        best: bestInfo(lastDebrief.record, lastDebrief.pressure),
        grades: gradeLetters(lastDebrief.grades),
        score: scoreInfo(lastDebrief),
        challenges: lastDebrief.challenges,
      });
    }
  });
  /** Check challenges and record newly completed when evacuation is successful; return to newly completed, newly unlocked equipment and total number of completed cases.*/
  function recordChallenges(
    stats: { shots: number; hits: number },
    grades: RunGrades,
    score: number,
    accuracy: number | null,
  ) {
    const state = loadChallengeState(),
      counts = runFacts.snapshot(),
      done = evaluateChallenges(
        {
          level: level?.id ?? DEFAULT_LEVEL_ID,
          pressure: runVariations.pressure.profile,
          daily: dailyRun !== null,
          time: run.time,
          retries: run.retries,
          grades,
          score,
          mutations,
          shots: counts.shots,
          hits: accuracy === null ? 0 : stats.hits,
          autoShots: counts.autoShots,
          kills: counts.kills,
          meleeKills: counts.meleeKills,
          damage: run.damage,
          quietRelays: run.quietRelays,
          relays: run.relays.length,
          pickups: counts.pickups,
          spotterTriple: counts.spotterTriple,
        },
        state.done,
      ),
      before = unlockedLoadout(state.done.length),
      all = [...state.done, ...done];
    if (!aiEval) saveChallengeState({ ...state, done: all });
    return {
      done,
      unlocked: unlockedLoadout(all.length).filter((id) => !before.includes(id)),
      total: all.length,
    };
  }
  const bestInfo = (record: Parameters<typeof formatBestInfo>[0], pressure: string) =>
    formatBestInfo(record, pressure, dailyRun);
  function enterPlaying(): void {
    player.enabled = true;
    hud.show(true);
    if (input.setGameplay) {
      input.setGameplay(true);
    }
    hud.setObjective(objectiveText());
    setGameState('playing');
    syncLookMode(true);
  }
  function objectiveText(): string {
    if (run.boarding) {
      const remain = Math.max(1, Math.ceil(missionFlow().boardSeconds - run.boardT));
      return translate(levelKey('ui.objHoldBoat'), { sec: remain });
    }
    if (run.allCut) {
      return translate(levelKey('ui.objBoat'));
    }
    // The pointer's progress is on the note.
    if (run.holding) {
      return translate(levelKey('ui.objHold'));
    }
    if (mastFight?.state.phase === 'fight') {
      return translate('ui.objMast', { left: mastFight.coresLeft() });
    }
    const remaining = run.relays.length - run.cut;
    if (run.cut === 0) {
      return translate(levelKey('ui.objCutThree'));
    }
    if (remaining === 1) {
      return translate(levelKey('ui.objCutLast'));
    }
    return translate('ui.objCutRemaining', { count: remaining });
  }
  function deadTakeaway(cut: number, total: number): string {
    if (run.escapeFailed) {
      return translate('ui.takeLaunchLeft');
    }
    if (mastFight?.state.phase === 'fight') {
      return translate('ui.takeAtMast', { left: mastFight.coresLeft() });
    }
    if (cut <= 0) {
      return translate(levelKey('ui.takeFellEarly'));
    }
    if (cut >= total) {
      return translate(levelKey('ui.takeNearBoat'));
    }
    return translate(levelKey('ui.takeMidRun'), { cut, total });
  }
  function syncLookMode(force: boolean): void {
    const lookMode = input.describeMode ? input.describeMode() : '';
    menus.setLookMode(lookMode);
    if (!(!force && lookMode === lastLookMode)) {
      lastLookMode = lookMode;
      ((): false | void => {
        if (
          game.state === 'playing' &&
          (input.mode === 'drag' ||
            (input.mode === 'lock' && !input.locked && !ctx.params.shot && !ctx.params.autostart))
        ) {
          return hud.message(lookMode, input.mode === 'drag' ? 7 : 4);
        }
        return game.state === 'playing' && input.locked && hud.message('', 0);
      })();
    }
  }
  if (input.onModeChange) {
    input.onModeChange((): void => {
      syncLookMode(false);
    });
  }
  ctx.events.on(GameEvents.InputLock, (payload): void => {
    const lockPayload = (payload ?? {}) as { locked?: boolean };
    if (lockPayload.locked) {
      hadLock = true;
      syncLookMode(false);
      return;
    }
    if (game.state === 'playing' && hadLock) {
      pauseGame();
    }
    hadLock = false;
  });
  document.addEventListener('visibilitychange', (): void => {
    if (document.hidden && game.state === 'playing') {
      pauseGame();
    }
  });
  addEventListener('keydown', (event: KeyboardEvent): void => {
    if (
      !(
        game.state !== 'title' ||
        menus.panelOpen ||
        (event.code !== 'Enter' && event.code !== 'NumpadEnter') ||
        // Hold on to the automatic repetition when you enter.
        event.repeat ||
        (event.target instanceof HTMLElement && event.target.closest('button, r-button'))
      )
    ) {
      callOptional(ctx.audio, 'resume');
      input.requestLock();
      startRun({});
    }
  });
  function pauseGame(): void {
    if (game.state === 'playing') {
      if (input.setGameplay) {
        input.setGameplay(false);
      }
      input.exitLock();
      callOptional(ctx.audio, 'setPaused', true);
      menus.setLookMode(
        ((): string => {
          if (input.mode === 'drag') {
            return input.describeMode();
          }
          if (input.touch) {
            return '';
          }
          return translate('ui.resumeMouse');
        })(),
      );
      hud.show(false);
      menus.show('paused');
      pauseInputDelay = 0.35;
      setGameState('paused');
    }
  }
  function resumeGame(_ignored: boolean): void {
    if (game.state === 'paused') {
      menus.show('none');
      callOptional(ctx.audio, 'setPaused', false);
      hud.show(true);
      if (input.setGameplay) {
        input.setGameplay(true);
      }
      hadLock = false;
      input.requestLock();
      setGameState('playing');
      setTimeout((): void => {
        syncLookMode(true);
      }, 700);
    }
  }
  const spawnPoolFor = function spawnPoolFor(type: string) {
    const zone = type === 'spotter' ? 'air' : 'ground',
      allSpawns = (level && level.enemySpawns) ?? [],
      matching = allSpawns.filter((spawn): boolean => spawn.type === zone);
    return (() => {
      if (matching.length) {
        return matching;
      }
      return allSpawns;
    })();
  };
  const pickSpawn = function pickSpawn(
    type: string,
    {
      minDist = missionFlow().spawnFar,
      from = player.pos,
      preferHidden = true,
    }: {
      minDist?: number;
      from?: Vector3;
      preferHidden?: boolean;
    } = {},
  ): Vector3 {
    const pool = spawnPoolFor(type);
    let best = null,
      bestScore = -1e9;
    for (const spawn of pool) {
      const distance = Math.hypot(spawn.pos.x - from.x, spawn.pos.z - from.z);
      let score = ctx.rng() * 1.5;
      score +=
        distance >= minDist
          ? 2 + Math.min(1, (distance - minDist) / 30) * 0.5
          : -(minDist - distance) / 4;
      // When the map gets bigger, it takes too Informatics a long time to reach the enemy: points are adviseable beyond the enemy's audio-visual distance.
      if (distance > SPAWN_MAX_DIST) {
        score -= (distance - SPAWN_MAX_DIST) / 8;
      }
      if (preferHidden) {
        scratchPos.copy(spawn.pos);
        scratchPos.y += type === 'spotter' ? 0 : 1;
        let visible = true;
        try {
          visible = ctx.physics.lineOfSight(scratchPos, player.eye);
        } catch (error) {
          log.errorOnce('game: spawn lineOfSight', error);
        }
        if (!visible) {
          score += 2.5;
        }
      }
      const lastUsed = run.used.get(spawn);
      if (lastUsed !== undefined && run.time - lastUsed < 6) {
        score -= 3;
      }
      if (score > bestScore) {
        bestScore = score;
        best = spawn;
      }
    }
    const result = new Vector3();
    if (best) {
      run.used.set(best, run.time);
      result.copy(best.pos);
      const jitterX = (ctx.rng() - 0.5) * 2.4,
        jitterZ = (ctx.rng() - 0.5) * 2.4;
      let canJitter = type === 'spotter';
      try {
        if (!canJitter) {
          canJitter = ctx.physics.nav.isWalkable(result.x + jitterX, result.z + jitterZ);
        }
      } catch {
        canJitter = false;
      }
      if (canJitter) {
        result.x += jitterX;
        result.z += jitterZ;
      }
    } else {
      const angle = ctx.rng() * Math.PI * 2,
        { terrain } = ctx.physics;
      result.set(
        clamp(from.x + Math.cos(angle) * 26, terrain.min[0] + 6, terrain.quayX - 4),
        0,
        clamp(from.z + Math.sin(angle) * 26, terrain.min[1] + 4, terrain.max[1] - 6),
      );
    }
    return (type === 'spotter' && result.y < 2.5 && (result.y = 6 + ctx.rng() * 3), result);
  };
  const spawnEnemy = function spawnEnemy(
    type: string,
    pos: Vector3,
    opts: object,
    forceElite: ReturnType<typeof rollElite> = null,
  ): unknown {
    let enemy = null;
    try {
      enemy = ctx.enemies.spawn(type, pos, opts);
    } catch (error: unknown) {
      log.error('[game] enemies.spawn threw', error);
    }
    // Gulls: 40% less blood per gull.
    const spawned = enemy as { hp?: number } | null;
    if (type === 'spotter' && hasMutation('swarm') && spawned && typeof spawned.hp === 'number') {
      spawned.hp *= SWARM_SPOTTER_HP;
    }
    // Elite: one to be thrown by pressure and cut relays (otherly designated by the elite of the Port Chief Patrol; see spawn MAtrols)
    const affix =
      spawned && !forceElite
        ? rollElite(type, eliteChance(runVariations.pressure.profile, run.cut), () => ctx.rng())
        : forceElite;
    if (spawned && affix) {
      applyElite(spawned, affix);
    }
    return enemy;
  };
  /** The effect of this game's mutacards, not all of Kari's (the previous one may have been mustered on the same page).*/
  /**
   * The effect of this game's mutated cards. Only at the moment when a card is turned on or off Treaties are returned to the value before the opening.
   * I don't touch anything that hasn't changed.
   */
  function applyMutations(): void {
    player.maxHealth = hasMutation('glass') ? GLASS_HEALTH : baseMaxHealth;
    const glass = hasMutation('glass');
    if (glass && glassDamageBefore === null) {
      glassDamageBefore = handfeel.weapon.damage;
      patchHandfeel({ weapon: { damage: glassDamageBefore * GLASS_DAMAGE } });
    } else if (!glass && glassDamageBefore !== null) {
      patchHandfeel({ weapon: { damage: glassDamageBefore } });
      glassDamageBefore = null;
    }
    const downpour = hasMutation('downpour');
    if (downpour !== downpourOn) {
      downpourOn = downpour;
      callOptional(ctx.ground, 'setRain', downpour ? 1 : baseRain);
      callOptional(ctx.audio, 'setStepGain', downpour ? DOWNPOUR_STEP_GAIN : 1);
    }
  }
  /** Challenge-unlocked starting loadout; empty on daily runs so everyone matches. */
  function equippedLoadout(): LoadoutId[] {
    return dailyRun ? [] : loadChallengeState().equipped;
  }
  /** Stabilized grips: scattered - 15%; modified only at the moment when loaded, unloaded, unloaded.*/
  function applyGrip(on: boolean): void {
    if (on && gripSpreadBefore === null) {
      gripSpreadBefore = { hip: handfeel.weapon.spreadHip, ads: handfeel.weapon.spreadAds };
      patchHandfeel({
        weapon: {
          spreadHip: gripSpreadBefore.hip * GRIP_SPREAD,
          spreadAds: gripSpreadBefore.ads * GRIP_SPREAD,
        },
      });
    } else if (!on && gripSpreadBefore !== null) {
      patchHandfeel({
        weapon: { spreadHip: gripSpreadBefore.hip, spreadAds: gripSpreadBefore.ads },
      });
      gripSpreadBefore = null;
    }
  }
  /** The director took a frame: fed the frame Comptroller ' s injuries, killed and fought the enemy in the vicinity; struck a thunderbolt at the beginning of his orgasm; the rain followed the stress.*/
  function updateDirector(dt: number): void {
    if (aiEval) {
      director = { tension: 0, phase: 'relax', phaseT: 0 };
      ctx.director = { tension: 0, phase: 'relax' };
      return;
    }
    let engagedNear = 0;
    for (const enemy of ctx.enemies.list) {
      if (
        enemy.alive &&
        enemy.mode === 'engage' &&
        enemy.pos &&
        enemy.pos.distanceToSquared(player.pos) < DIRECTOR_NEAR_M * DIRECTOR_NEAR_M
      ) {
        engagedNear += 1;
      }
    }
    const step = stepDirector(
      director,
      { damage: directorDamage, kills: directorKills, engagedNear },
      dt,
    );
    director = step.state;
    directorDamage = directorKills = 0;
    ctx.director = { tension: director.tension, phase: director.phase };
    if (step.peaked) {
      ctx.events.emit(GameEvents.Thunder, { intensity: 0.9 });
    }
    // It's already the worst rain in the storm.
    if (!hasMutation('downpour')) {
      // It's not less rain than this.
      const rain = Math.min(1, baseRain * (1 + 0.4 * director.tension));
      if (Math.abs(rain - lastRain) > 0.03) {
        lastRain = rain;
        callOptional(ctx.ground, 'setRain', rain);
      }
    }
  }
  function hasMutation(id: MutationId): boolean {
    return mutations.includes(id);
  }
  function spawnPatrols(): void {
    const origin = (level.playerStart && level.playerStart.pos) ?? player.pos;
    // The station: the one focused on, the director and the mutated card were shut down, and the odd timing was just scrip seeds. Come on.
    if (aiEval) {
      for (let i = 0; i < AI_EVAL_PATROL; i += 1) {
        spawnEnemy(aiFocus, pickSpawn(aiFocus, { minDist: 18, from: origin }), {
          state: 'patrol',
        });
      }
      return;
    }
    const patrol = runVariations.pressure.patrol;
    // Portmaster patrol: 60% more blood than an extra pair of elite dogs
    if (hasMutation('patrol')) {
      const affixes = affixesFor('lurcher');
      for (let i = 0; i < PATROL_ELITES; i += 1) {
        spawnEnemy(
          'lurcher',
          pickSpawn('lurcher', { minDist: 36, from: origin, preferHidden: true }),
          { state: 'patrol' },
          affixes[Math.floor(ctx.rng() * affixes.length)] ?? 'armored',
        );
      }
    }
    for (const kind of ['spotter', 'lurcher']) {
      for (let spawnIndex = 0; spawnIndex < (atKey(patrol, kind) ?? 0); spawnIndex += 1) {
        spawnEnemy(kind, pickSpawn(kind, { minDist: 32, from: origin, preferHidden: true }), {
          state: 'patrol',
        });
      }
    }
  }
  const queueWave = function queueWave(waveIdx: number): void {
    if (aiEval) {
      return;
    }
    const waves = runVariations.pressure.waves;
    const wave = waves[Math.min(waveIdx, waves.length - 1)],
      kinds = [];
    const spotters = readDefined(wave).spotter * (hasMutation('swarm') ? 2 : 1);
    for (let spotterIndex = 0; spotterIndex < spotters; spotterIndex += 1) {
      kinds.push('spotter');
    }
    for (let lurcherIndex = 0; lurcherIndex < readDefined(wave).lurcher; lurcherIndex += 1) {
      kinds.splice(Math.min(kinds.length, 1 + lurcherIndex * 2), 0, 'lurcher');
    }
    let sumX = 0,
      sumZ = 0;
    kinds.forEach((kind: string, order: number): void => {
      const spawnPos = pickSpawn(kind);
      sumX += spawnPos.x - player.pos.x;
      sumZ += spawnPos.z - player.pos.z;
      run.queue.push({
        type: kind,
        pos: spawnPos,
        at: run.time + 1.6 + order * runVariations.pressure.spawnStagger,
      });
    });
    run.waveHot = 30;
    const bearing = ((Math.atan2(sumX, -sumZ) * 180) / Math.PI + 360) % 360;
    if (hud.warn) {
      const dir = hudCompassPoints()[Math.round(bearing / 45) % 8] ?? translate('ui.compassN');
      hud.warn(translate('ui.contactWarn', { dir }), 3.4);
    }
  };
  const drainSpawnQueue = function drainSpawnQueue(dt: number): void {
    // Evaluation station: Queue all empty, only Effectiveness by Script Player 's KEEP (same seeds, by game time)
    if (aiEval) {
      run.queue.length = 0;
      return;
    }
    // The director's breathing period: the queued reinforcements were set aside, the whole body was moved back and back, and the follow-up was always lined up (also waiting).
    // So it' Suppresses them all.
    const holding = holdSpawns(director) && !run.boarding;
    if (holding) {
      for (const entry of run.queue) {
        entry.at += dt;
      }
    }
    const alive = aliveEnemyCount();
    for (let queueIndex = 0; !holding && queueIndex < run.queue.length; queueIndex += 1) {
      const entry = run.queue[queueIndex];
      if (run.time < readDefined(entry).at) {
        continue;
      }
      if (alive >= runVariations.pressure.maxAlive) {
        readDefined(entry).at = run.time + 1;
        continue;
      }
      if (
        !spawnEnemy(readDefined(entry).type, readDefined(entry).pos, {
          state: 'alert',
          target: player.pos,
        }) &&
        !ctx.enemies.stub &&
        (readDefined(entry).tries = (readDefined(entry).tries || 0) + 1) < 6
      ) {
        readDefined(entry).at = run.time + 1.5;
        continue;
      }
      run.queue.splice(queueIndex, 1);
      callOptional(ctx.enemies, 'alert', player.pos, 60);
      break;
    }
    if (run.allCut) {
      run.pursuitT -= dt;
      if (
        run.pursuitT <= 0 &&
        run.pursuitLeft > 0 &&
        !run.queue.length &&
        alive < runVariations.pressure.pursuitMinAlive
      ) {
        run.pursuitT = runVariations.pressure.pursuitEvery;
        run.pursuitLeft -= 1;
        const kind = ((): 'lurcher' | 'spotter' => {
          if (ctx.rng() < 0.6) {
            return 'spotter';
          }
          return 'lurcher';
        })();
        run.queue.push({
          type: kind,
          pos: pickSpawn(kind),
          at: run.time + 0.5,
        });
      }
      if (run.pursuitT <= 0) {
        run.pursuitT = 4;
        callOptional(ctx.enemies, 'alert', player.pos, 90);
      }
    }
  };
  function aliveEnemyCount(): number {
    try {
      return ctx.enemies.aliveCount
        ? ctx.enemies.aliveCount()
        : ctx.enemies.list.filter((enemy): boolean => enemy.alive).length;
    } catch {
      return 0;
    }
  }
  const enemyNear = function enemyNear(radius: number): boolean {
    const enemies = (ctx.enemies && ctx.enemies.list) ?? [];
    for (let enemyIndex = 0; enemyIndex < enemies.length; enemyIndex += 1) {
      const enemy = enemies[enemyIndex];
      if (
        enemy &&
        enemy.alive &&
        enemy.pos &&
        Math.hypot(enemy.pos.x - player.pos.x, enemy.pos.z - player.pos.z) < radius
      ) {
        return true;
      }
    }
    return false;
  };
  ctx.events.on(GameEvents.EnemyAlert, (): void => {
    run.alertT = 10;
    if (game.state === 'playing' && !run.contactSaid) {
      run.contactSaid = true;
      if (hud.radio) {
        sayRadio(hudRadioLines().contact, 3.2, 'urgent');
      }
    }
  });
  ctx.events.on(GameEvents.PlayerHit, (payload): void => {
    run.alertT = Math.max(run.alertT, 8);
    const amount = (payload as { amount?: number } | undefined)?.amount;
    if (game.state === 'playing' && typeof amount === 'number' && amount > 0) {
      run.damage += amount;
      directorDamage += amount;
    }
  });
  ctx.events.on(GameEvents.PlayerRescued, (): void => {
    if (game.state === 'playing') {
      hud.message(translate('ui.hauledOut'), 2.5);
    }
  });
  const nearestRelay = function nearestRelay() {
    let best = null,
      bestDist = missionFlow().interactRange;
    for (const relay of run.relays) {
      if (relay.cut) {
        continue;
      }
      const dx = relay.o.pos.x - player.pos.x,
        dz = relay.o.pos.z - player.pos.z,
        dist = Math.hypot(dx, dz);
      if (
        !(
          dist > bestDist ||
          Math.abs((relay.o.pos.y || 0) - player.pos.y) > 2.5 ||
          (dist > 0.9 &&
            (dx * player.forward.x + dz * player.forward.z) /
              (dist * Math.max(0.2, Math.hypot(player.forward.x, player.forward.z))) <
              missionFlow().interactFacing)
        )
      ) {
        best = relay;
        bestDist = dist;
      }
    }
    return best;
  };
  const updateObjectives = function updateObjectives(dt: number): void {
    const nearest = (() => {
      if (player.alive) {
        return nearestRelay();
      }
      return null;
    })();
    for (const relay of run.relays) {
      if (!relay.cut) {
        ((): false | void => {
          if (
            wantInteract({
              state: game.state,
              interactHeld: input.down('interact'),
              inRange: relay === nearest,
              facingOk: true,
              objectiveActive: true,
            })
          ) {
            return (
              relay.cutting || ((relay.cutting = true), setRelayVisual(relay.o, 'cutting')),
              (relay.t += dt / missionFlow().cutSeconds),
              ctx.events.emit(GameEvents.ObjectiveProgress, {
                id: relay.id,
                t: Math.min(1, relay.t),
              }),
              relay.t >= 1 && completeRelay(relay)
            );
          }
          return (
            relay.t > 0 &&
            ((relay.t = Math.max(0, relay.t - dt * 1.6)),
            relay.cutting &&
              ((relay.cutting = false),
              setRelayVisual(relay.o, 'live'),
              ctx.events.emit(GameEvents.ObjectiveProgress, {
                id: relay.id,
                t: 0,
              })))
          );
        })();
      }
    }
    if (nearest && !nearest.cut) {
      if (hud.setPrompt) {
        hud.setPrompt(
          translate(levelKey('ui.cutRelayShort'), { short: nearest.short }),
          saturate(nearest.t),
        );
      }
    } else {
      if (hud.setPrompt) {
        hud.setPrompt(null);
      }
    }
    if (run.holding && level.hold) {
      updateHold(dt, level.hold);
    }
    if (mastFight) {
      // Only when people stand at the extraction point and are on board.
      const exit = level.extraction,
        onBoard =
          run.boarding &&
          !!exit &&
          Math.hypot(exit.pos.x - player.pos.x, exit.pos.z - player.pos.z) < (exit.radius || 2.5);
      mastFight.update(dt, player, onBoard);
      if (mastFight.state.phase === 'escape') {
        hud.setTimer?.(mastFight.state.escapeLeft);
      }
    }
    const extraction = level.extraction;
    if (extraction && extraction.pos) {
      const extractionDist = Math.hypot(
          extraction.pos.x - player.pos.x,
          extraction.pos.z - player.pos.z,
        ),
        inZone =
          extractionDist < (extraction.radius || 2.5) &&
          Math.abs(extraction.pos.y - player.pos.y) < 3.5;
      // GTFO / Payday beat: enter zone → last threat window (boarding hold) → hard clear → debrief.
      if (run.allCut && player.alive) {
        if (inZone) {
          if (!run.boarding) {
            run.boarding = true;
            run.boardT = 0;
            run.pursuitLeft = 0;
            if (!run.queue.length && aliveEnemyCount() < missionFlow().boardMinAlive) {
              const kind = ((): 'lurcher' | 'spotter' => {
                if (ctx.rng() < 0.55) {
                  return 'spotter';
                }
                return 'lurcher';
              })();
              run.queue.push({
                type: kind,
                pos: pickSpawn(kind),
                at: run.time + 0.35,
              });
              run.waveHot = Math.max(run.waveHot, missionFlow().boardSeconds + 2);
            }
            if (!run.boardSaid) {
              run.boardSaid = true;
              if (hud.radio) {
                sayRadio(hudRadioCopy(levelKey('ui.radioBoard')), 3.2);
              }
            }
            run.intensity = 1;
            callOptional(ctx.audio, 'setIntensity', 1);
          }
          const wasBoardTick = run.boardT > 0;
          run.boardT += dt;
          hud.setObjective(objectiveText(), wasBoardTick);
          if (run.boardT >= missionFlow().boardSeconds) {
            finishExtraction();
          }
        } else if (run.boarding) {
          run.boardT = Math.max(0, run.boardT - dt * 1.35);
          if (run.boardT <= 0) {
            run.boarding = false;
            hud.setObjective(objectiveText());
          } else {
            hud.setObjective(objectiveText(), true);
          }
        }
      } else if (inZone && !run.allCut && !run.holding && run.extractHint <= 0) {
        // While the hold runs the objective line already shows the charge; "it wants the card" would contradict it
        run.extractHint = 8;
        hud.message(translate(levelKey('ui.boatUnderFire')), 3.5);
      }
      run.extractHint = Math.max(0, run.extractHint - dt);
    }
  };
  function completeRelay(relay: RunRelay): void {
    relay.cut = true;
    relay.cutting = false;
    relay.t = 1;
    run.cut += 1;
    // No alarms: no enemy has recently found you, no assault (alertt has been down to 0), no enemy on the field is at war.
    if (
      run.alertT <= 0 &&
      !ctx.enemies.list.some((enemy) => enemy.alive && enemy.mode === 'engage')
    ) {
      run.quietRelays += 1;
    }
    setRelayVisual(relay.o, 'cut');
    const total = run.relays.length;
    ctx.events.emit(GameEvents.ObjectiveDone, {
      id: relay.id,
      index: run.cut,
      total: total,
    });
    if (hud.setRelays) {
      hud.setRelays(run.cut, total);
    }
    if (hud.setPrompt) {
      hud.setPrompt(null);
    }
    player.addShake(0.18);
    queueWave(run.cut - 1);
    if (run.cut >= total && level.hold) {
      startHold(level.hold);
    } else if (run.cut >= total && mastFight) {
      mastFight.start();
      sayRadio(hudRadioCopy('ui.radioMast'), 4.5);
      hud.setRelays?.(0, level.mast?.cores.length ?? 3, 'ui.hudCores');
    } else if (run.cut >= total) {
      finishObjectives();
    } else {
      if (hud.radio) {
        (() => {
          const lines = hudRadioLines();
          sayRadio(lines.cut[Math.min(run.cut - 1, lines.cut.length - 1)]!, 3.6);
        })();
      }
    }
    hud.setObjective(objectiveText());
    refreshMarkers();
  }
  /** Both the interface and the stakeout were completed: pursuit started, waiting for evacuation.*/
  function finishObjectives(): void {
    run.allCut = true;
    run.pursuitLeft = runVariations.pressure.pursuitExtra;
    run.pursuitT = 12;
    ctx.events.emit(GameEvents.ObjectiveAll, {});
    if (hud.radio) {
      sayRadio(hudRadioLines().all, 4.5, 'briefing');
    }
  }
  function startHold(hold: NonNullable<GameLevel['hold']>): void {
    run.holding = true;
    run.holdT = 0;
    run.holdWaves = 0;
    run.holdHalf = false;
    hold.gate.userData.setState?.('charging');
    if (hud.radio) {
      sayRadio(hudRadioLines().hold, 4.5, 'urgent');
    }
  }
  /**
   * Sites: stand in circles and move back at half speed; one third and two/3 Initial wave (and then wave after interactive point).
   */
  function updateHold(dt: number, hold: NonNullable<GameLevel['hold']>): void {
    if (!player.alive) {
      return;
    }
    const dist = Math.hypot(hold.pos.x - player.pos.x, hold.pos.z - player.pos.z);
    const inside = dist <= hold.radius && Math.abs(hold.pos.y - player.pos.y) < 3;
    run.holdT = inside ? run.holdT + dt : Math.max(0, run.holdT - dt * 0.5);
    const share = Math.min(1, run.holdT / hold.seconds);
    hold.gate.userData.charge = share;
    while (run.holdWaves < 2 && share >= (run.holdWaves + 1) / 3) {
      run.holdWaves += 1;
      queueWave(run.cut - 1 + run.holdWaves);
    }
    // Progress is on Pilates from the gate control cabinets; people leave the circle and charge a warning when they fall back (more than once in seconds).
    run.holdHint = Math.max(0, run.holdHint - dt);
    if (!inside && run.holdT > 0 && run.holdHint <= 0) {
      run.holdHint = 6;
      hud.message(translate(levelKey('ui.holdLeft')), 2.5);
    }
    // Only Actual in the Circle: When people are not in the Circle, the radio robbed the alarm.
    if (inside) {
      ctx.events.emit(GameEvents.ObjectiveProgress, { id: 'hold', t: share });
    }
    // The meter under the crosshair is where the player looks; the objective line keeps the same numbers for the record
    const zoneLabel = translate(levelKey('ui.holdLabel'));
    hud.setZone?.(
      zoneLabel,
      share,
      inside
        ? null
        : translate('ui.objDistance', {
            objective: zoneLabel,
            m: Math.max(1, Math.ceil(dist - hold.radius)).toLocaleString(getLocale()),
          }),
    );
    // The objective line carries the charge while in the ring, the distance to it while outside (silent: no retype)
    hud.setObjective(
      inside
        ? translate('ui.objProgress', {
            objective: objectiveText(),
            pct: Math.floor(share * 100).toLocaleString(getLocale()),
          })
        : translate('ui.objDistance', {
            objective: objectiveText(),
            m: Math.max(1, Math.ceil(dist - hold.radius)).toLocaleString(getLocale()),
          }),
      true,
    );
    if (!run.holdHalf && share >= 0.5 && share < 1) {
      run.holdHalf = true;
      sayRadio(hudRadioCopy(levelKey('ui.radioHoldHalf')), 3.5, 'urgent');
    }
    if (share >= 1) {
      run.holding = false;
      hud.setZone?.(null);
      hold.gate.userData.setState?.('open');
      finishObjectives();
      hud.setObjective(objectiveText());
      refreshMarkers();
    }
  }
  ctx.events.on(GameEvents.PlayerDead, (): void => {
    if (!(game.state !== 'playing' && game.state !== 'paused')) {
      if (input.setGameplay) {
        input.setGameplay(false);
      }
      input.exitLock();
      if (hud.setPrompt) {
        hud.setPrompt(null);
      }
      hud.setZone?.(null);
      hud.show(false);
      if (hud.clearRadio) {
        hud.clearRadio();
      }
      menus.setDead({
        time: run.time,
        relays: run.cut,
        total: run.relays.length,
        take: deadTakeaway(run.cut, run.relays.length),
      });
      setGameState('dead');
    }
  });
  function finishExtraction(): void {
    hud.setTimer?.(null);
    player.invulnerable = true;
    player.enabled = false;
    run.boarding = false;
    // Door closed: hard-clear combat before debrief (industry scoreboard freeze).
    run.queue.length = 0;
    run.waveHot = 0;
    run.pursuitLeft = 0;
    callOptional(ctx.enemies, 'clear');
    if (input.setGameplay) {
      input.setGameplay(false);
    }
    input.exitLock();
    if (hud.setPrompt) {
      hud.setPrompt(null);
    }
    hud.setZone?.(null);
    hud.show(false);
    ctx.events.emit(GameEvents.ExtractionReached, {});
    if (hud.clearRadio) {
      hud.clearRadio();
    }
    if (hud.radio) {
      sayRadio(hudRadioLines().done, 2.2, 'briefing');
    }
    const stats = (ctx.combat && ctx.combat.stats) ?? {
        shots: 0,
        hits: 0,
        kills: 0,
      },
      accuracy = stats.shots > 0 ? clamp(stats.hits / stats.shots, 0, 1) : null,
      grades = gradeRun({
        time: run.time,
        quietRelays: run.quietRelays,
        relays: run.relays.length,
        accuracy,
        damage: run.damage,
        retries: run.retries,
      }),
      tier = grades.overall,
      multiplier = mutationMultiplier(mutations),
      score = runScore(
        grades.time + grades.stealth + grades.accuracy + grades.damage,
        run.time,
        multiplier,
      ),
      rating = ratingLabel(tier);
    lastDebrief = {
      time: run.time,
      accuracy: accuracy,
      kills: stats.kills || 0,
      retries: run.retries,
      tier: tier,
      // Every day, it's a game.
      record: saveRun(
        dailyRun
          ? `daily:${dailyRun}`
          : recordKey(level?.id ?? DEFAULT_LEVEL_ID, runVariations.pressure.profile),
        {
          time: run.time,
          tier,
          score,
        },
      ),
      score,
      multiplier,
      mutations: [...mutations],
      pressure: runVariations.pressure.profile,
      grades,
      challenges: recordChallenges(stats, grades, score, accuracy),
    };
    menus.setDebrief({
      time: lastDebrief.time,
      accuracy: lastDebrief.accuracy,
      kills: lastDebrief.kills,
      retries: lastDebrief.retries,
      rating: rating,
      take: debriefTakeaway(tier, run.retries),
      best: bestInfo(lastDebrief.record, lastDebrief.pressure),
      grades: gradeLetters(grades),
      score: scoreInfo(lastDebrief),
      challenges: lastDebrief.challenges,
    });
    trackEvent('mission_complete', {
      mission: level.id ?? 'default',
      duration_s: Math.round(lastDebrief.time),
      retries: lastDebrief.retries,
    });
    setGameState('complete');
  }
  function updateGame(dt: number): boolean {
    switch (((stateTime += dt), game.state)) {
      case 'title':
        return (updateTitleCam(dt), false);
      case 'intro':
        return (
          (post.fade = 1 - smoothstep(0.25, Math.min(introDuration, 2.6), stateTime)),
          !locationCardShown &&
            stateTime > 0.5 &&
            ((locationCardShown = true), menus.locationCard(true)),
          !introRadioSaid &&
            stateTime > 1.3 &&
            ((introRadioSaid = true), sayRadio(hudRadioLines().intro, 4.2, 'briefing'), true),
          stateTime > introDuration - 0.6 &&
            !hud.root?.classList.contains('on') &&
            (hud.show(true), hud.setObjective(objectiveText())),
          stateTime >= introDuration &&
            (menus.locationCard(false), (post.fade = 0), enterPlaying()),
          true
        );
      case 'playing': {
        run.time += dt;
        post.fade = damp(post.fade || 0, 0, 6, dt);
        if (pauseInputDelay > 0) {
          pauseInputDelay -= dt;
        }
        if (wantPause({ state: game.state, pausePressed: input.pressed('pause') })) {
          return (pauseGame(), false);
        }
        updateObjectives(dt);
        if (game.state !== 'playing') {
          return true;
        }
        updateDirector(dt);
        if (input.pressed('launcher')) {
          launchGrenade();
        }
        if (input.pressed('emp')) {
          throwEmp();
        }
        updateGrenades(dt);
        drainSpawnQueue(dt);
        run.alertT = Math.max(0, run.alertT - dt);
        run.waveHot = Math.max(0, run.waveHot - dt);
        const alive = aliveEnemyCount();
        if (run.waveHot > 0 && alive === 0 && !run.queue.length && run.waveHot < 24) {
          run.waveHot = 0;
        }
        const intensity = ((): 1 | 0.6 | 0.15 => {
          if (run.allCut || run.queue.length || (run.waveHot > 0 && alive > 0)) {
            return 1;
          }
          return ((): 0.6 | 0.15 => {
            if (run.alertT > 0 || (alive > 0 && enemyNear(26))) {
              return 0.6;
            }
            return 0.15;
          })();
        })();
        return (
          intensity !== run.intensity &&
            ((run.intensity = intensity), callOptional(ctx.audio, 'setIntensity', intensity)),
          ((): false | void | 0.8 => {
            if (
              input.mode === 'lock' &&
              !input.locked &&
              !input.touch &&
              !ctx.params.shot &&
              !ctx.params.autostart
            ) {
              return (
                (lockHintTimer -= dt),
                lockHintTimer <= 0 && ((lockHintTimer = 2), hud.message(input.describeMode(), 2.6))
              );
            }
            return (lockHintTimer = 0.8);
          })(),
          !run.lowSaid &&
            player.alive &&
            // 30% of the ceiling: when the glass cannon drops to 60, 30 is half.
            player.health < player.maxHealth * 0.3 &&
            ((run.lowSaid = true), sayRadio(hudRadioLines().low, 3, 'urgent'), true),
          true
        );
      }
      case 'paused':
        return (
          ((): number | false | true | void => {
            if (pauseInputDelay > 0) {
              return (pauseInputDelay -= dt);
            }
            return (
              wantResume({ state: game.state, pausePressed: input.pressed('pause') }) &&
              (menus.closePanel() || resumeGame(false))
            );
          })(),
          false
        );
      case 'dead':
        return (
          (post.saturation = damp(post.saturation ?? 1, 0.12, 2.2, dt)),
          (post.fade = damp(post.fade || 0, 0.55, 1.4, dt)),
          stateTime > 1.5 &&
            menus.screen !== 'dead' &&
            (menus.show('dead'), callOptional(ctx.audio, 'setIntensity', 0.15)),
          true
        );
      case 'complete':
        return (
          (post.fade = damp(post.fade || 0, 0.72, 0.9, dt)),
          (post.saturation = damp(post.saturation ?? 1, baseSaturation * 0.7, 1, dt)),
          // Boarding already sold the "door closing" beat — show debrief sooner.
          stateTime > 1.6 &&
            menus.screen !== 'complete' &&
            (menus.show('complete'), callOptional(ctx.audio, 'setIntensity', 0.15)),
          true
        );
    }
    return false;
  }
  return (
    buildCinematicPath(),
    (player.enabled = false),
    hud.show(false),
    callOptional(ctx.weapon, 'setVisible', false),
    input.setGameplay && input.setGameplay(false),
    callOptional(ctx.audio, 'setIntensity', 0.15),
    ctx.params.shot || ctx.params.autostart || menus.show('title'),
    game
  );
}
export { createGame };
