import { translate } from '../i18n';
import { trackEvent } from '../analytics';
import { Vector2, Vector3, PlaneGeometry } from './three/binds';
import {
  createEventBus,
  playerDims,
  addChildMesh,
  emptySystems,
  createRng,
  resolveQuality,
} from './core/prelude';
import { createMaterials, materialsModule } from './materials';
import { createPhysics } from './physics';
import { createProps, propsModule } from './props';
import { createRender, renderModule } from './render';
import { WebGpuUnavailableError } from './gpu';
import { createAudio } from './systems/audio';
import { createCombat } from './systems/combat';
import { createPickups } from './systems/pickups';
import { applyDailyParams } from './systems/daily';
import { createRadioChatter } from './systems/radio-chatter';
import { createEnemies, enemiesModule } from './systems/enemies';
import { createFx, fxModule } from './systems/fx';
import { createGame } from './systems/game';
import { createHud, savedQualityName } from './systems/hud';
import { createInput } from './systems/input';
import { createPlayer } from './systems/player';
import { createWeapon, weaponModule } from './systems/weapon';
import type { EngineModule, GameContext } from './context';
import { createBackdrop, backdropModule } from './world/backdrop';
import { createGround, groundModule } from './world/ground';
import { createLevel, levelModule } from './world/level';
import {
  handfeel,
  patchHandfeel,
  resetHandfeel,
  type HandfeelConfig,
  type HandfeelPatch,
} from './systems/handfeel';
import {
  applyRunVariations,
  patchRunVariations,
  resetRunVariations,
  resolveRunVariations,
  runVariations,
  type RunVariationsConfig,
  type RunVariationsPatch,
} from './core/run-variations';
import { lurcherStats as weaponLurcherStats } from './systems/enemies/lurcher';
import { spotterStats as weaponSpotterStats } from './systems/enemies/spotter';
import {
  applyFrustumPolicyToWorld,
  getPerfSnapshot,
  setLastFrameMs,
  setLoopCpu,
} from './systems/perf';
import { loadA11y } from './systems/a11y';
import { loadKeybinds } from './systems/keybinds';
import { loadBakeCache, pruneBakeCache } from './core/bake-cache';
import type { Object3D } from './three/binds';

import { installErrorCapture, log } from './core/log';
import { DEFAULT_LEVEL_ID, LEVEL_DEFS, LEVEL_STORAGE_KEY } from './world/levels';

const syncEnemyTelegraphFromRun = (): void => {
  weaponSpotterStats.telegraph = runVariations.telegraph.spotterTelegraphSec;
  weaponLurcherStats.telegraph = runVariations.telegraph.lurcherTelegraphSec;
};

declare global {
  interface Document {
    webkitFullscreenElement?: Element | null;
    webkitFullscreenEnabled?: boolean;
    webkitExitFullscreen?: () => Promise<void>;
  }
  interface HTMLElement {
    webkitRequestFullscreen?: () => Promise<void>;
  }
  interface Window {
    webkitAudioContext?: typeof AudioContext;
    __frames: number;
    __ready: boolean;
    __fatal: string | null;
    __errors: string[];
    __G?: GameContext;
    __setShot?: (params: Record<string, unknown>) => void;
    __stats?: () => Record<string, unknown>;
    /** Live gunfeel / hit-feedback table (see systems/handfeel.ts). */
    __handfeel?: HandfeelConfig;
    __patchHandfeel?: (patch: HandfeelPatch) => HandfeelConfig;
    __resetHandfeel?: () => HandfeelConfig;
    /** Same-map pressure / mood / telegraph table (see core/run-variations.ts). */
    __runVariations?: RunVariationsConfig;
    __patchRunVariations?: (patch: RunVariationsPatch) => RunVariationsConfig;
    __resetRunVariations?: () => RunVariationsConfig;
  }
}

type ShowcaseModule = {
  /** Accessor for the showcase function (registry.ts assignModule stores a getter-of-getter). */
  showcase?: () => (ctx: GameContext) => unknown;
};

const showcaseRegistry: Record<string, ShowcaseModule> = {
  mats: materialsModule,
  level: levelModule,
  backdrop: backdropModule,
  ground: groundModule,
  fx: fxModule,
  weapon: weaponModule,
  enemies: enemiesModule,
  props: propsModule,
  render: renderModule,
};

type ShowcaseName = keyof typeof showcaseRegistry;
type EmptySystemName = keyof typeof emptySystems;

window.__frames = 0;
window.__ready = false;
window.__fatal = null;
window.__errors = [];
window.__handfeel = handfeel;
window.__patchHandfeel = patchHandfeel;
window.__resetHandfeel = resetHandfeel;
window.__runVariations = runVariations;
window.__patchRunVariations = (patch: RunVariationsPatch): RunVariationsConfig => {
  const next = patchRunVariations(patch);
  syncEnemyTelegraphFromRun();
  return next;
};
window.__resetRunVariations = (): RunVariationsConfig => {
  const next = resetRunVariations();
  syncEnemyTelegraphFromRun();
  return next;
};

const bootOverlay = document.getElementById('boot');
const bootProgress = document.getElementById('boot-fill');

const asModule = function asModule(value: unknown): EngineModule {
  if (value !== null && typeof value === 'object') {
    return value as EngineModule;
  }
  return {};
};

const setCtx = function setCtx(ctx: GameContext, name: string, value: unknown): void {
  (ctx as Record<string, unknown>)[name] = value;
};

const getCtx = function getCtx(ctx: GameContext, name: string): unknown {
  return (ctx as Record<string, unknown>)[name];
};

const callModuleUpdate = function callModuleUpdate(mod: unknown, dt: number): void {
  const record = asModule(mod);
  const update = record['update'];
  if (typeof update === 'function') {
    (update as (delta: number) => void)(dt);
  }
};

const errorText = function errorText(value: unknown): string {
  if (value !== null && typeof value === 'object' && 'stack' in value) {
    return String((value as { stack?: unknown }).stack);
  }
  return String(value);
};

/** blocking: full-screen overlay above menus (GPU lost—refresh only). */
const showFatal = function showFatal(message: string, text: string, blocking = false): void {
  window.__fatal = message;
  log.error(`[fatal] ${message}`);
  let fatalNode = document.getElementById('fatal');
  if (!fatalNode) {
    fatalNode = document.createElement('div');
    fatalNode.id = 'fatal';
    const appNode = document.getElementById('app');
    if (appNode) {
      appNode.appendChild(fatalNode);
    }
  }
  fatalNode.textContent = text;
  fatalNode.classList.toggle('is-blocking', blocking);
};
const bootBanner = (message: string): void =>
  showFatal(message, translate('ui.bootFail', { error: message }));

window.addEventListener('error', (event: ErrorEvent): void => {
  window.__errors.push(event.message);
});

installErrorCapture((message): void => {
  window.__errors.push(message);
}, errorText);

const bootFail = (): Promise<void> =>
  new Promise<void>((resolve): void => {
    setTimeout((): void => {
      resolve();
    }, 0);
  });

const bootDom = async function bootDom(message: string, progress: number): Promise<void> {
  // Progress stages stay in the console; the on-screen subtitle keeps the
  // i18n boot line (do not overwrite with English stage copy like "Flooding the apron").
  if (message) {
    log.info(`[boot] ${message}`);
  }
  if (bootProgress) {
    bootProgress.style.width = Math.round(progress * 100) + '%';
  }
  await bootFail();
};

const INTRO_SEEN_KEY = 'cordon.introSeen';

/**
 * Title intro (game.css title-in): faster on return visits; any key or click skips to the end during intro.
 * Clicks still reach buttons; keys only skip (not forwarded) so Enter does not start the game while skipping.
 * Call before the boot splash fades out.
 */
const prepareTitleIntro = function prepareTitleIntro(): void {
  const html = document.documentElement;
  let seen = false;
  try {
    seen = Boolean(localStorage.getItem(INTRO_SEEN_KEY));
    localStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Private mode: no storage—always play first-visit timing
  }
  html.classList.toggle('intro-seen', seen);
  if (
    html.classList.contains('a11y-reduce-motion') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const end = (): void => {
    removeEventListener('keydown', skipKey, true);
    removeEventListener('pointerdown', skipPointer, true);
  };
  const finish = (): void => {
    html.classList.add('intro-skip');
    end();
  };
  const skipKey = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    finish();
  };
  const skipPointer = (): void => {
    finish();
  };
  addEventListener('keydown', skipKey, true);
  addEventListener('pointerdown', skipPointer, true);
  // Match game.css intro duration: first 0.15s + 4×70ms + 0.6s; return 4×30ms + 0.4s
  setTimeout(end, seen ? 560 : 1050);
};

const boot = async function boot(): Promise<void> {
  const params = Object.fromEntries(new URLSearchParams(location.search));
  // Daily run: seed and map from date, before stored map preference
  applyDailyParams(params);
  // Map from settings; URL ?level= wins when present
  if (!params['level']) {
    try {
      const stored = localStorage.getItem(LEVEL_STORAGE_KEY);
      if (stored && Object.hasOwn(LEVEL_DEFS, stored)) {
        params['level'] = stored;
      }
    } catch {
      // No localStorage (private mode): default map
    }
  }
  // Opt-in only: ?bench or #bench. The previous `!params.bench` defaulted bench ON
  // and stole the camera / disabled the player on every normal visit.
  const isBench = Object.hasOwn(params, 'bench') || location.hash === '#bench';
  if (isBench) {
    params['noaudio'] = '1';
    params['autostart'] = '1';
  }

  loadKeybinds();
  loadA11y();

  const seed = +(params['seed'] || 4_207);
  const rng = createRng(seed);
  const resolvedRun = resolveRunVariations({
    params,
    seed,
    unitRandom: () => rng(),
  });
  applyRunVariations(resolvedRun);
  syncEnemyTelegraphFromRun();

  const quality = resolveQuality(params['q'] || (params['shot'] ? 'test' : savedQualityName()));
  quality.rain = Math.max(0, Math.min(1.6, quality.rain * runVariations.mood.rainScale));

  const ctx: GameContext = {
    params,
    events: createEventBus(),
    rng,
    time: { t: 0, dt: 0, frame: 0, real: 0 },
    quality,
  };
  window.__G = ctx;
  log.info(
    `[run] seed=${runVariations.seed} pressure=${runVariations.pressure.profile} mood=${runVariations.mood.profile}`,
  );

  const showKey = params['show'];
  const showcaseName: ShowcaseName | null = ((): null | string => {
    if (showKey && Object.hasOwn(showcaseRegistry, showKey)) {
      return showKey;
    }
    return null;
  })();
  ctx.showcase = showcaseName;

  let shotCam: { pos: InstanceType<typeof Vector3>; look: InstanceType<typeof Vector3> } | null =
    null;

  const shotParamText = (value: unknown): string => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    return '';
  };
  const applyShotParams = function applyShotParams(shotParams: Record<string, unknown>): void {
    if (shotParams['cam']) {
      const parts = shotParamText(shotParams['cam']).split(',').map(Number);
      shotCam = {
        pos: new Vector3(parts[0], parts[1], parts[2]),
        look: new Vector3(parts[3] ?? 0, parts[4] ?? 1, parts[5] ?? 0),
      };
    }
    if (shotParams['cam'] === '') {
      shotCam = null;
    }
    if (shotParams['fov'] && ctx.camera) {
      ctx.camera.fov = +shotParamText(shotParams['fov']);
      ctx.camera.updateProjectionMatrix();
    }
    if (shotParams['exposure'] && ctx.render) {
      ctx.render['exposure'] = +shotParamText(shotParams['exposure']);
    }
  };
  window.__setShot = applyShotParams;

  const loadModule = async function loadModule(
    name: string,
    _label: string,
    factory: () => unknown,
    optional = false,
  ): Promise<void> {
    const startedAt = performance.now();
    try {
      setCtx(ctx, name, await factory());
    } catch (error: unknown) {
      log.error(`[boot] module "${name}" failed: ${errorText(error)}`);
      if (optional || !Object.hasOwn(emptySystems, name)) {
        throw error;
      }
      const emptyFactory = emptySystems[name as EmptySystemName];
      setCtx(ctx, name, emptyFactory());
    }
    const elapsed = performance.now() - startedAt;
    if (elapsed > 150) {
      log.info(`[boot] ${name} ${elapsed.toFixed(0)}ms`);
    }
  };

  const bootStartedAt = performance.now();
  await bootDom('Waking the renderer (WebGPU)', 0.04);
  try {
    await Promise.all([
      loadBakeCache(),
      loadModule('render', 'render', () => createRender(ctx), true),
    ]);
  } catch (error: unknown) {
    if (error instanceof WebGpuUnavailableError) {
      trackEvent('webgpu_unsupported', { reason: error.message.slice(0, 100) });
      bootBanner(
        `${error.message} — Cordon is WebGPU-only (no WebGL fallback). Use Chrome/Edge or a WebGPU build.`,
      );
      throw error;
    }
    throw error;
  }
  const renderMod = asModule(ctx.render);
  // true after GPU loss: main loop stops (loss during boot may occur before setAnimationLoop below)
  let gpuLost = false;
  // Mid-game GPU loss: renderer stopped submitting—prompt refresh (no auto device rebuild).
  // Stop loop, mute, freeze state so player is not hit blind; pause match to show pause menu
  (
    renderMod['gpu'] as { onDeviceLost?: (h: (reason: string) => void) => void } | undefined
  )?.onDeviceLost?.((reason) => {
    gpuLost = true;
    (ctx.game as { pause?: () => void } | undefined)?.pause?.();
    ctx.renderer?.setAnimationLoop(null);
    (ctx.audio as { setPaused?: (on: boolean) => void } | undefined)?.setPaused?.(true);
    showFatal(`GPU device lost: ${reason}`, translate('ui.gpuLost', { reason }), true);
  });
  if (renderMod['renderer']) {
    ctx.renderer = renderMod['renderer'] as NonNullable<GameContext['renderer']>;
  }
  if (renderMod['scene']) {
    ctx.scene = renderMod['scene'] as NonNullable<GameContext['scene']>;
  }
  if (renderMod['camera']) {
    ctx.camera = renderMod['camera'] as NonNullable<GameContext['camera']>;
  }
  if (renderMod['viewCamera']) {
    ctx.viewCamera = renderMod['viewCamera'] as NonNullable<GameContext['viewCamera']>;
  }

  await bootDom('Mixing paint, rust and rain', 0.12);
  await loadModule('mats', 'materials', () => createMaterials(ctx));
  ctx.physics = createPhysics(ctx);
  ctx.props = asModule(createProps(ctx));
  ctx.input = (() => {
    if (showcaseName) {
      return asModule(tickEngine());
    }
    return asModule(createInput(ctx));
  })();

  if (showcaseName) {
    const mats = ctx.mats;
    const scene = ctx.scene;
    if (!mats || !scene) {
      throw new Error('showcase boot missing mats/scene');
    }
    const plane = addChildMesh(
      new PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
      mats.get('concrete'),
      {
        cast: false,
      },
    );
    // Ground showcase (world/ground-setup.ts groundShowcase) finds this by name and swaps real ground
    plane.name = 'showcase-floor';
    scene.add(plane);
    ctx.level = {
      stub: true,
      playerStart: { pos: new Vector3(0, 0, 4), yaw: 0 },
      objectives: [],
      enemySpawns: [],
      zones: [],
      interiorBoxes: [],
      cinematicPath: [],
      extraction: { pos: new Vector3(), radius: 2 },
      groundSurfaceAt: (): string => 'concrete',
      update: (_delta?: unknown): undefined => undefined,
    };
    ctx.backdrop = asModule(emptySystems.backdrop());
    ctx.ground = asModule(emptySystems.ground());
    ctx.physics?.build?.();
    if (showcaseName === 'fx') {
      await loadModule('fx', 'fx', () => createFx(ctx));
    } else {
      try {
        ctx.fx = asModule(await createFx(ctx));
      } catch {
        ctx.fx = asModule(emptySystems.fx());
      }
    }
    ctx.audio = asModule(emptySystems.audio());
    ctx.hud = asModule(emptySystems.hud());
    ctx.player = asModule(nowMs(ctx));
    ctx.combat = asModule(createCombat(ctx));
    ctx.weapon = asModule(emptySystems.weapon());
    ctx.enemies = asModule(emptySystems.enemies());
    ctx.game = {
      state: 'showcase',
      update: (): boolean => false,
      start: (): undefined => undefined,
    };

    let showcaseInfo: EngineModule = {};
    try {
      const showcaseFn = showcaseRegistry[showcaseName]?.showcase?.();
      if (typeof showcaseFn === 'function') showcaseInfo = asModule(await showcaseFn(ctx));
    } catch (error: unknown) {
      bootBanner(`showcase "${showcaseName}" threw: ${errorText(error)}`);
    }
    ctx.showcaseInfo = showcaseInfo;
    const cam = showcaseInfo['cam'];
    if (Array.isArray(cam)) {
      const target = (() => {
        if (Array.isArray(showcaseInfo['target'])) {
          return showcaseInfo['target'] as number[];
        }
        return [0, 1, 0];
      })();
      applyShotParams({ cam: [...cam, ...target].join(',') });
    }
  } else {
    await bootDom('Stacking containers', 0.34);
    await loadModule('level', 'level', () => createLevel(ctx), true);
    await bootDom('Raising the cranes', 0.5);
    await loadModule('backdrop', 'backdrop', () => createBackdrop(ctx));
    await bootDom('Flooding the apron', 0.58);
    await loadModule('ground', 'ground', () => createGround(ctx));
    if (ctx.ground?.['stub'] === true) {
      const mats = ctx.mats;
      const scene = ctx.scene;
      if (mats && scene) {
        const plane = addChildMesh(
          new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
          mats.get('asphalt'),
          { cast: false },
        );
        scene.add(plane);
      }
    }
    ctx.physics?.build?.();
    try {
      const worldRoots: Array<Object3D | null | undefined> = [
        (ctx.level?.['root'] as Object3D | undefined) ?? null,
        (ctx.backdrop?.['root'] as Object3D | undefined) ?? null,
        (ctx.ground?.['root'] as Object3D | undefined) ?? null,
      ];
      const audit = applyFrustumPolicyToWorld(worldRoots);
      log.info(
        `[perf] frustum enabled=${audit.enabled} keptOff=${audit.keptOff} alreadyOn=${audit.alreadyOn}`,
      );
    } catch (err: unknown) {
      log.error('[perf] frustum policy failed', err);
    }
    await bootDom('Loading tracers and smoke', 0.66);
    await loadModule('fx', 'fx', () => createFx(ctx));
    await loadModule('audio', 'audio', () =>
      (() => {
        if (params['noaudio']) {
          return emptySystems.audio();
        }
        return createAudio(ctx);
      })(),
    );
    ctx.player = asModule(createPlayer(ctx));
    ctx.combat = asModule(createCombat(ctx));
    await bootDom('Checking the rifle', 0.74);
    await loadModule('weapon', 'weapon', () => createWeapon(ctx));
    await bootDom('Waking the machines', 0.82);
    await loadModule('enemies', 'enemies', () => createEnemies(ctx));
    await loadModule('pickups', 'pickups', () => createPickups(ctx));
    await loadModule('hud', 'hud', () => createHud(ctx));
    await loadModule('chatter', 'chatter', () => createRadioChatter(ctx));
    ctx.game = asModule(createGame(ctx));
  }

  await bootDom('Waiting for first light', 0.92);
  try {
    const onReady = ctx.render?.['onLevelReady'];
    if (typeof onReady === 'function') {
      await (onReady as () => Promise<void> | void)();
    }
  } catch (error: unknown) {
    log.error(`[boot] render.onLevelReady failed: ${errorText(error)}`);
  }

  let smoothedDt = 0;
  window.__stats = () => {
    const renderStats = ctx.render?.['stats'];
    const statsBase = (() => {
      if (typeof renderStats === 'function') {
        return asModule((renderStats as () => unknown)());
      }
      return {};
    })();
    const combatStats = (() => {
      const raw = ctx.combat?.['stats'];
      if (raw && typeof raw === 'object') {
        return asModule(raw);
      }
      return {};
    })();
    const weaponAmmo = (() => {
      const ammo = ctx.weapon?.['ammo'];
      if (typeof ammo === 'number') {
        return ammo;
      }
      return null;
    })();
    return {
      ...statsBase,
      fps: smoothedDt ? +(1 / smoothedDt).toFixed(1) : 0,
      state: ctx.game?.['state'],
      shots: (() => {
        const shots = combatStats['shots'];
        if (typeof shots === 'number') {
          return shots;
        }
        return 0;
      })(),
      ammo: weaponAmmo,
      seed: runVariations.seed,
      pressure: runVariations.pressure.profile,
      mood: runVariations.mood.profile,
      level: (() => {
        const id = ctx.level?.['id'];
        if (typeof id === 'string') {
          return id;
        }
        return params['level'] || DEFAULT_LEVEL_ID;
      })(),
      perf: getPerfSnapshot(),
      frameMs: smoothedDt ? +(smoothedDt * 1e3).toFixed(2) : 0,
    };
  };
  // Soft-GL / CI helpers: skip cinematic intro after Deploy without changing presets.
  (
    window as Window & {
      __skipIntro?: () => void;
    }
  ).__skipIntro = (): void => {
    const start = ctx.game?.['start'];
    if (typeof start === 'function') {
      (start as (opts: { skipIntro: boolean }) => void)({ skipIntro: true });
    }
  };

  if (params['cam']) {
    applyShotParams(params);
  }
  if (params['fov']) {
    applyShotParams({ fov: params['fov'] });
  }
  if (!showcaseName && (params['shot'] || params['autostart'])) {
    try {
      const start = ctx.game?.['start'];
      if (typeof start === 'function') {
        (start as (opts: { skipIntro: boolean }) => void)({ skipIntro: true });
      }
    } catch (error: unknown) {
      log.error('[boot] game.start failed', error);
    }
  }

  const setVisible = ctx.weapon?.['setVisible'];
  if (params['noweapon'] && typeof setVisible === 'function') {
    (setVisible as (visible: boolean) => void)(false);
  }
  if (isBench) {
    frameStats(ctx);
  }
  await bootDom('Ready', 1);
  trackEvent('boot_ready', { duration_ms: Math.round(performance.now() - bootStartedAt) });
  pruneBakeCache();
  if (bootOverlay) {
    if (!showcaseName && !params['shot'] && !params['autostart']) {
      prepareTitleIntro();
    }
    bootOverlay.classList.add('done');
    setTimeout((): void => {
      bootOverlay.hidden = true;
    }, 700);
  }

  // Stage remaining procedural mat bakes after Ready (same tex sizes; spreads GPU hitch).
  const matsApi = ctx.mats as
    | {
        names?: string[];
        prewarm?: (names?: readonly string[], opts?: { budgetMs?: number }) => number;
      }
    | undefined;
  if (matsApi && typeof matsApi.prewarm === 'function') {
    const pending = [...(matsApi.names ?? [])];
    const pumpMats = (): void => {
      if (!pending.length) {
        return;
      }
      const batch = pending.splice(0, 8);
      const baked = matsApi.prewarm?.(batch, { budgetMs: 3 }) ?? 0;
      if (baked < batch.length) {
        pending.unshift(...batch.slice(baked));
      }
      if (pending.length) {
        setTimeout(pumpMats, 16);
      }
    };
    setTimeout(pumpMats, 200);
  }

  let lastNow = performance.now();
  let wetness = runVariations.mood.wetnessOutdoor;
  const loopErr: Record<string, number> = {};
  const runUpdate = (name: string, dt: number): void => {
    const mod = getCtx(ctx, name);
    if (!mod) {
      return;
    }
    try {
      callModuleUpdate(mod, dt);
    } catch (error: unknown) {
      if (!loopErr[name]) {
        loopErr[name] = 1;
        log.error(`[loop] ${name}.update threw: ${errorText(error)}`);
      }
    }
  };

  const renderer = ctx.renderer;
  if (!renderer) {
    throw new Error('renderer missing after boot');
  }

  renderer.setAnimationLoop((): void => {
    if (gpuLost) {
      renderer.setAnimationLoop(null);
      return;
    }
    const now = performance.now();
    const loopStart = now;
    const dt = (now - lastNow) / 1e3;
    lastNow = now;
    smoothedDt = smoothedDt ? smoothedDt * 0.95 + dt * 0.05 : dt;
    setLastFrameMs(smoothedDt * 1e3);
    let step = Math.min(dt, 0.05);
    if (params['dt']) {
      step = +params['dt'];
    }
    const time = ctx.time;
    if (time) {
      time.dt = step;
      time.t += step;
      time.real = now / 1e3;
      time.frame += 1;
    }
    runUpdate('input', step);

    let playing = false;
    try {
      const gameUpdate = ctx.game?.['update'];
      const gameState = ctx.game?.['state'];
      // Industry pattern (CoD/Destiny/Doom debrief): freeze combat sim once the
      // run leaves `playing`. `complete`/`dead` still return true from game.update
      // for camera/post fades, but must not keep AI shooting behind the review UI.
      playing =
        typeof gameUpdate === 'function' &&
        (gameUpdate as (delta: number) => unknown)(step) !== false &&
        (gameState === 'playing' || gameState === 'intro');
    } catch (error: unknown) {
      if (!loopErr['game']) {
        loopErr['game'] = 1;
        log.error(`[loop] game.update threw: ${errorText(error)}`);
      }
    }

    if (showcaseName) {
      try {
        callModuleUpdate(ctx.showcaseInfo, step);
      } catch (error: unknown) {
        if (!loopErr['showcase']) {
          loopErr['showcase'] = 1;
          log.error(`[loop] showcase update threw: ${errorText(error)}`);
        }
      }
    } else if (playing) {
      runUpdate('player', step);
      runUpdate('weapon', step);
      runUpdate('enemies', step);
      runUpdate('pickups', step);
      runUpdate('chatter', step);
    }

    const setWetness = ctx.weapon?.['setWetness'];
    const interiorBoxes = ctx.level?.['interiorBoxes'];
    if (typeof setWetness === 'function' && Array.isArray(interiorBoxes) && interiorBoxes[0]) {
      const boxes = interiorBoxes as Array<{
        min: { x: number; z: number };
        max: { x: number; y: number; z: number };
      }>;
      const camera = ctx.camera;
      if (camera) {
        const position = camera.position;
        const inside = boxes.some(
          (box) =>
            position.x > box.min.x &&
            position.x < box.max.x &&
            position.z > box.min.z &&
            position.z < box.max.z &&
            position.y < box.max.y,
        );
        const wetTarget = inside
          ? runVariations.mood.wetnessIndoor
          : runVariations.mood.wetnessOutdoor;
        wetness += (wetTarget - wetness) * Math.min(1, step * (inside ? 0.25 : 0.6));
        try {
          (setWetness as (value: number) => void)(wetness);
        } catch {
          /* ignore wetness failures */
        }
      }
    }

    if (ctx.game?.['state'] !== 'paused') {
      runUpdate('fx', step);
      runUpdate('ground', step);
      runUpdate('level', step);
      runUpdate('backdrop', step);
      runUpdate('mats', step);
    }
    runUpdate('audio', step);
    runUpdate('hud', step);

    if (shotCam && ctx.camera) {
      ctx.camera.position.copy(shotCam.pos);
      ctx.camera.lookAt(shotCam.look);
    }

    const benchFrame = ctx.bench?.['frame'];
    if (typeof benchFrame === 'function') {
      (benchFrame as (frameDt: number) => void)(dt);
    }

    const renderStart = performance.now();
    try {
      const frame = ctx.render?.['frame'];
      if (typeof frame === 'function') {
        (frame as (delta: number) => void)(step);
      }
    } catch (error: unknown) {
      if (!loopErr['render']) {
        loopErr['render'] = 1;
        log.error(`[loop] render.frame threw: ${errorText(error)}`);
      }
    }
    setLoopCpu(renderStart - loopStart, performance.now() - renderStart);

    const endFrame = ctx.input?.['endFrame'];
    if (typeof endFrame === 'function') {
      (endFrame as () => void)();
    }
    window.__frames += 1;
    if (window.__frames === 2) {
      window.__ready = true;
    }
  });
};

function frameStats(ctx: GameContext): void {
  const panel = document.createElement('pre');
  panel.id = 'bench';
  panel.style.cssText =
    'position:absolute;left:12px;top:12px;z-index:90;margin:0;padding:10px 12px;font:12px/1.45 "IBM Plex Mono",ui-monospace,monospace;color:#d8f0d0;background:rgba(0,0,0,.72);white-space:pre-wrap;max-width:min(560px,90vw);pointer-events:none';
  const appNode = document.getElementById('app');
  if (appNode) {
    appNode.appendChild(panel);
  }

  let gpuName = 'unknown';
  try {
    const renderStats = ctx.render?.['stats'];
    if (typeof renderStats === 'function') {
      const stats = asModule((renderStats as () => unknown)());
      // Prefer top-level `adapterInfo` (gpu.stats / render.stats). Fall back to
      // `restore.adapterInfo` for older stats shapes that only nested status.
      const top = stats['adapterInfo'];
      const nested = asModule(stats['restore'])['adapterInfo'];
      const info = typeof top === 'string' && top.length > 0 ? top : nested;
      if (typeof info === 'string' && info.length > 0) {
        gpuName = info;
      }
    }
  } catch {
    /* ignore gpu probe failures */
  }

  const level = asModule(ctx.level);
  const cinematicPath = level['cinematicPath'];
  const path = (() => {
    if (Array.isArray(cinematicPath) && cinematicPath.length >= 2) {
      return cinematicPath as { pos: number[]; look: number[] }[];
    }
    return [
      { pos: [-32, 1.7, 6], look: [0, 2, 5] },
      { pos: [10, 1.7, 6], look: [30, 6, 0] },
    ];
  })();

  const samples: number[] = [];
  let elapsed = 0;
  let lastReport = 0;
  const duration = 30;
  const fromPos = new Vector3();
  const toPos = new Vector3();
  const fromLook = new Vector3();
  const toLook = new Vector3();

  const player = asModule(ctx.player);
  if (player) {
    player['enabled'] = false;
  }

  ctx.bench = {
    frame(frameDt: number): void {
      elapsed += frameDt;
      const pathT = ((elapsed / duration) % 1) * (path.length - 1);
      const index = Math.min(path.length - 2, Math.floor(pathT));
      const blend = pathT - index;
      const smooth = blend * blend * (3 - 2 * blend);
      const fromKeyframe = path[index];
      const toKeyframe = path[index + 1];
      if (!fromKeyframe || !toKeyframe || !ctx.camera) {
        return;
      }
      fromPos.fromArray(fromKeyframe.pos);
      toPos.fromArray(toKeyframe.pos);
      fromLook.fromArray(fromKeyframe.look);
      toLook.fromArray(toKeyframe.look);
      ctx.camera.position.lerpVectors(fromPos, toPos, smooth);
      ctx.camera.lookAt(fromLook.lerp(toLook, smooth));
      if (elapsed > 2) {
        samples.push(frameDt * 1e3);
      }
      if (samples.length > 3e3) {
        samples.shift();
      }
      if (elapsed - lastReport > 1 && samples.length > 10) {
        lastReport = elapsed;
        const sorted = samples.slice().toSorted((left, right): number => left - right);
        const avg = sorted.reduce((sum, value): number => sum + value, 0) / sorted.length;
        const p99 = sorted[Math.floor(sorted.length * 0.99)] ?? avg;
        const median = sorted[sorted.length >> 1] ?? avg;
        const renderStats = ctx.render?.['stats'];
        const stats = (() => {
          if (typeof renderStats === 'function') {
            return asModule((renderStats as () => unknown)());
          }
          return {};
        })();
        const size = (() => {
          if (ctx.renderer) {
            return ctx.renderer.getDrawingBufferSize(new Vector2());
          }
          return { x: 0, y: 0 };
        })();
        const qualityName = ctx.quality?.name ?? 'unknown';
        panel.textContent = `CORDON BENCH  t=${elapsed.toFixed(0)}s
GPU: ${gpuName}
buffer ${size.x}x${size.y}  quality ${qualityName}  dpr ${window.devicePixelRatio}
frame ms avg ${avg.toFixed(1)}  median ${median.toFixed(1)}  p99 ${p99.toFixed(1)}  => ${(1e3 / avg).toFixed(0)} fps
stats ${JSON.stringify(stats)}
errors ${window.__errors.length}${((): string => {
          if (window.__errors.length) {
            return (
              `
 - ` +
              window.__errors.slice(0, 6).join(`
 - `)
            );
          }
          return '';
        })()}`;
      }
    },
  };
}

function tickEngine(): EngineModule {
  const noop = (): void => undefined;
  return {
    move: { x: 0, y: 0 },
    look: { dx: 0, dy: 0 },
    fire: false,
    ads: false,
    sprint: false,
    crouch: false,
    locked: false,
    touch: false,
    sensitivity: 1,
    down: (): boolean => false,
    pressed: (): boolean => false,
    update: noop,
    endFrame: noop,
    requestLock: noop,
    exitLock: noop,
  };
}

function nowMs(_ctx: GameContext): EngineModule {
  return {
    pos: new Vector3(0, 0, 4),
    vel: new Vector3(),
    yaw: 0,
    pitch: 0,
    health: 100,
    maxHealth: 100,
    alive: true,
    onGround: true,
    sprinting: false,
    crouching: false,
    ads: 0,
    speed: 0,
    eye: new Vector3(0, playerDims.eye, 4),
    forward: new Vector3(0, 0, -1),
    enabled: false,
    reset: (): undefined => undefined,
    damage: (): undefined => undefined,
    heal: (): undefined => undefined,
    addRecoil: (): undefined => undefined,
    addShake: (): undefined => undefined,
    update: (_delta?: unknown): undefined => undefined,
  };
}

export { boot, frameStats, nowMs, tickEngine };
