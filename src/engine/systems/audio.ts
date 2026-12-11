import { readDefined } from '../core/prelude';
import {
  fxBusWorld,
  fxClamp,
  fxParamV,
  fxMusic,
  fxRenderSound,
  fxRenderSoundAsync,
  fxSetPos,
  fxSoundBank,
  fxTime,
} from './fx-synth';
import type { GameContext } from '../context';
import { log } from '../core/log';
import { GameEvents, type GameEventName } from '../core/events';
import { runVariations } from '../core/run-variations';
import { resolveLevelDef } from '../world/levels';
import { createRadioDsp, type RadioMood, type RadioVoiceMode } from './radio-dsp';
import {
  asAudioEvent,
  asEnemy,
  asRecord,
  ctxString,
  DEFAULT_SHOT,
  eventAliases,
  impactBySurface,
  musicBus,
  readBoxes,
  readPos,
  soundBank,
  stepBySurface,
  WEAPON_SHOTS,
  type AudioEvent,
  type AudioShared,
  type LoopControl,
  type LoopPosIn,
  type LoopVoice,
  type MusicBed,
  type ReadyFn,
  type RelayHum,
  type RenderedClip,
  type RuntimeAudio,
  type SelfTestOpts,
  type ShotOpts,
  type SoundDef,
  type SynthJob,
  type TrackState,
  type Voice,
  type VoiceBus,
  type AudioEnemy,
} from './audio/types';
import {
  createAudioMixer,
  makePanner as createSpatialPanner,
  setNodePosition,
} from './audio/mixer';
import { createRadioController } from './audio/radio';
import { renderAudioSelfTest } from './audio/self-test';

const createAudio = async function createAudio(ctx: GameContext) {
  const AudioContextClass =
    typeof window < 'u' && (window.AudioContext ?? window.webkitAudioContext);
  if (!AudioContextClass) {
    return (log.warn('[audio] WebAudio unavailable \u2014 running silent'), fxSetPos());
  }

  const startRuntime = () => {
    try {
      const audioContext = new AudioContextClass({ latencyHint: 'interactive' });
      return createAudioRuntime(ctx, audioContext, null);
    } catch {
      return null;
    }
  };

  // Defer constructing AudioContext until the first user gesture so browsers do not log
  // "The AudioContext was not allowed to start" autoplay warnings during initial boot.
  const userActivation =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation
      : undefined;
  const hasGesture = !userActivation || Boolean(userActivation.hasBeenActive);
  if (hasGesture) {
    const rt = startRuntime();
    return rt ?? (log.warn('[audio] WebAudio unavailable \u2014 running silent'), fxSetPos());
  }

  let runtime: ReturnType<typeof createAudioRuntime> | null = null;
  let pendingVolume: number | null = null;
  let pendingVoice: RadioVoiceMode | boolean | null = null;
  let pendingPaused: boolean | null = null;
  let pendingIntensity: number | null = null;
  let pendingInterior: number | null = null;
  let pendingStepGain: number | null = null;
  const silent = fxSetPos();
  const gestureEvents = ['pointerdown', 'keydown', 'touchend', 'mousedown'] as const;

  const activate = (): ReturnType<typeof createAudioRuntime> | null => {
    if (runtime) return runtime;
    if (typeof window < 'u') {
      for (const ev of gestureEvents) {
        window.removeEventListener(ev, onGesture, true);
      }
    }
    const rt = startRuntime();
    if (!rt) return null;
    runtime = rt;
    if (pendingVolume !== null) rt.setVolume(pendingVolume);
    if (pendingVoice !== null) rt.setVoice(pendingVoice);
    if (pendingPaused !== null) rt.setPaused(pendingPaused);
    if (pendingIntensity !== null) rt.setIntensity(pendingIntensity);
    if (pendingInterior !== null) rt.setInterior(pendingInterior);
    if (pendingStepGain !== null) rt.setStepGain(pendingStepGain);
    rt.resume();
    return rt;
  };

  const onGesture = (): void => {
    activate();
  };

  if (typeof window < 'u') {
    for (const ev of gestureEvents) {
      window.addEventListener(ev, onGesture, { capture: true, passive: true });
    }
  }

  return Object.assign({}, silent, {
    get ctx() {
      return runtime?.ctx ?? null;
    },
    resume(): void {
      const rt = activate();
      rt?.resume();
    },
    play(...args: Parameters<ReturnType<typeof createAudioRuntime>['play']>): boolean {
      return runtime ? runtime.play(...args) : false;
    },
    loop(...args: Parameters<ReturnType<typeof createAudioRuntime>['loop']>) {
      return runtime ? runtime.loop(...args) : silent.loop();
    },
    update(dt: number): void {
      runtime?.update(dt);
    },
    get ready() {
      return runtime ? runtime.ready : Promise.resolve();
    },
    selfTest(raw?: SelfTestOpts) {
      const rt = activate();
      return rt ? rt.selfTest(raw) : Promise.resolve(null);
    },
    setIntensity(v: number): void {
      pendingIntensity = v;
      runtime?.setIntensity(v);
    },
    setInterior(v: number): void {
      pendingInterior = v;
      runtime?.setInterior(v);
    },
    setVolume(v: number): void {
      pendingVolume = v;
      runtime?.setVolume(v);
    },
    setStepGain(v: number): void {
      pendingStepGain = v;
      runtime?.setStepGain(v);
    },
    setVoice(mode: RadioVoiceMode | boolean): void {
      pendingVoice = mode;
      runtime?.setVoice(mode);
    },
    playRadioClip(buffer: AudioBuffer, mood: RadioMood = 'tactical'): void {
      runtime?.playRadioClip(buffer, mood);
    },
    setPaused(v: boolean): void {
      pendingPaused = v;
      runtime?.setPaused(v);
    },
    names: Object.keys(soundBank).filter((k): boolean => !soundBank[k]?.isIR),
    get intensity() {
      return runtime ? runtime.intensity : 0;
    },
    get interior() {
      return runtime ? runtime.interior : 0;
    },
    debug() {
      return runtime ? runtime.debug() : { state: 'deferred' };
    },
  });
};
/** Weapon id → its shot sound and tail gain; unknown ids fall back to the rifle. */

function createAudioRuntime(ctx: GameContext, audioCtx: RuntimeAudio, shared: AudioShared | null) {
  const seaTerrain = resolveLevelDef(ctx.params).terrain;
  const events = ctx.events,
    rand = Math.random,
    isRunning = (): boolean => (shared ? true : audioCtx.state === 'running'),
    buffers = (() => {
      if (shared) {
        return shared.bufs;
      }
      return new Map<string, AudioBuffer>();
    })(),
    readyCbs = new Map<string, ReadyFn[]>();
  let synthMs = 0,
    bufCount = 0,
    bootMs = 0;
  function loadBuffer(name: string, spec: RenderedClip): AudioBuffer {
    const first = spec.channels[0];
    if (!first) {
      throw new TypeError("Cannot read properties of undefined (reading 'length')");
    }
    const pe = audioCtx.createBuffer(spec.channels.length, first.length, spec.sampleRate);
    for (let ye = 0; ye < spec.channels.length; ye += 1) {
      const channel = spec.channels[ye];
      if (!channel) {
        throw new TypeError("Cannot read properties of undefined (reading 'length')");
      }
      pe.getChannelData(ye).set(channel);
    }
    buffers.set(name, pe);
    bufCount += 1;
    const ge = readyCbs.get(name);
    if (ge) {
      readyCbs.delete(name);
      for (const ye of ge) {
        try {
          ye(pe);
        } catch (Le: unknown) {
          log.error('[audio] ready callback', Le);
        }
      }
    }
    return pe;
  }
  const irSampleRate = (te: string): undefined | number =>
    soundBank[te]?.isIR ? audioCtx.sampleRate : undefined;
  const synthVariant = function synthVariant(name: string, variant: number): AudioBuffer {
    const pe = performance.now(),
      ge = loadBuffer(
        name + '#' + variant,
        fxRenderSound(name, variant, irSampleRate(name)) ??
          ((): never => {
            throw new TypeError("Cannot read properties of null (reading 'channels')");
          })(),
      );
    return ((synthMs += performance.now() - pe), ge);
  };
  const synthQueue: SynthJob[] = [],
    queuedNames = new Set();
  for (const te of [...fxBusWorld, ...Object.keys(fxSoundBank)]) {
    const he = soundBank[te];
    if (!(!he || queuedNames.has(te))) {
      queuedNames.add(te);
      for (let pe = 0; pe < he.n; pe += 1) {
        if (!buffers.has(te + '#' + pe)) {
          ((): number | AudioBuffer => {
            if (he.boot) {
              return synthVariant(te, pe);
            }
            return synthQueue.push({ name: te, v: pe, k: te + '#' + pe, steps: null });
          })();
        }
      }
    }
  }
  bootMs = synthMs;
  let resolveReady: (value?: void) => void = (): void => {};
  const readyPromise = new Promise<void>((resolve): void => {
    resolveReady = resolve;
  });
  const pumpSynthQueue = function pumpSynthQueue(): void {
    const te = performance.now();
    for (; synthQueue.length;) {
      const he = synthQueue[0];
      if (!he) {
        break;
      }
      if (buffers.has(he.k)) {
        synthQueue.shift();
        continue;
      }
      if (!he.steps) {
        const job = fxRenderSoundAsync(he.name, he.v, irSampleRate(he.name));
        if (!job) {
          throw new TypeError("Cannot read properties of null (reading 'step')");
        }
        he.steps = job;
      }
      let pe: RenderedClip | null = null;
      try {
        pe = he.steps.step();
      } catch (ge: unknown) {
        log.error(`[audio] synthesis failed for ${he.k}`, ge);
        synthQueue.shift();
        continue;
      }
      if (pe) {
        loadBuffer(he.k, pe);
        synthQueue.shift();
        onBufferReadyHook(he.name);
      }
      if (performance.now() - te > 6) {
        break;
      }
    }
    synthMs += performance.now() - te;
    if (synthQueue.length) {
      setTimeout(pumpSynthQueue, 12);
    } else {
      resolveReady();
    }
  };
  if (shared) {
    resolveReady();
  } else {
    setTimeout(pumpSynthQueue, 120);
  }
  const whenBufferReady = function whenBufferReady(
    name: string,
    variant: number,
    cb: ReadyFn,
  ): void {
    const ge = name + '#' + variant;
    const ye = buffers.get(ge);
    if (ye) {
      cb(ye);
      return;
    }
    const waiters = readyCbs.get(ge) ?? [];
    waiters.push(cb);
    readyCbs.set(ge, waiters);
    const Le = synthQueue.findIndex((ke): boolean => ke.k === ge);
    const queued = synthQueue[Le];
    if (Le > 0 && queued && !queued.steps) {
      const [ke] = synthQueue.splice(Le, 1);
      if (ke) {
        synthQueue.splice(synthQueue[0]?.steps ? 1 : 0, 0, ke);
      }
    }
  };
  const {
    makeGain,
    masterVolumeGain,
    muffleFilter,
    pauseFadeGain,
    buses,
    musicDuckGain,
    outdoorSend,
    indoorSend,
    outdoorReverb,
    indoorReverb,
    connectToBus,
  } = createAudioMixer(audioCtx, whenBufferReady);
  const makePanner = (hrtf: boolean): PannerNode => createSpatialPanner(audioCtx, hrtf);
  const voicePools: Record<VoiceBus, Voice[]> = { world: [], near: [], dry: [], music: [] };
  const poolFor = function poolFor(bus: string | undefined): Voice[] {
    if (bus === 'world' || bus === 'near' || bus === 'dry' || bus === 'music') {
      return voicePools[bus];
    }
    return voicePools.near;
  };
  const makeOcclusionFilter = (): BiquadFilterNode => {
    const f = audioCtx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2e4;
    if (f.Q) f.Q.value = 0.7;
    return f;
  };
  const allocVoice = function allocVoice(bus: VoiceBus, spatial: boolean): void {
    const pe: Voice = {
      g: makeGain(0),
      lpf: null,
      pan: null,
      src: null,
      end: 0,
      start: 0,
      name: '',
      pri: 0,
    };
    if (spatial) {
      const lpf = makeOcclusionFilter();
      const pan = makePanner(false);
      pe.lpf = lpf;
      pe.pan = pan;
      pe.g.connect(lpf);
      lpf.connect(pan);
      pan.connect(buses[bus]);
    } else {
      pe.g.connect(buses[bus]);
    }
    voicePools[bus].push(pe);
  };
  for (let te = 0; te < 22; te += 1) {
    allocVoice('world', true);
  }
  for (let te = 0; te < 12; te += 1) {
    allocVoice('near', false);
  }
  for (let te = 0; te < 8; te += 1) {
    allocVoice('dry', false);
  }
  for (let te = 0; te < 3; te += 1) {
    allocVoice('music', false);
  }
  const listenerPos = { x: 0, y: 1.7, z: 0 };
  const occFrom: [number, number, number] = [0, 0, 0];
  const occTo: [number, number, number] = [0, 0, 0];
  let occCheckTimer = 0;
  const isAudioOccluded = (x: number, y: number, z: number): boolean => {
    const los = ctx.physics?.lineOfSight;
    if (typeof los !== 'function') {
      return false;
    }
    const dx = x - listenerPos.x;
    const dy = y - listenerPos.y;
    const dz = z - listenerPos.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < 2.25 || d2 > 4225) {
      return false;
    }
    occFrom[0] = listenerPos.x;
    occFrom[1] = listenerPos.y;
    occFrom[2] = listenerPos.z;
    occTo[0] = x;
    occTo[1] = y;
    occTo[2] = z;
    return !los(occFrom, occTo);
  };
  let unlocked = false,
    isPaused = false,
    volume = 0.9,
    gameState = ctxString(ctx.game, 'state', 'title'),
    interiorTarget = 0,
    interiorMix = 0,
    intensityFloor = 0,
    combatHeat = 0,
    musicIntensity = 0,
    muffle = 0,
    musicDuck = 1,
    pauseFade = 1,
    ambienceLevel = 0,
    lastShotTime = -9,
    lastTailTime = -9,
    lastShotTail = 1,
    shotVariant = 0,
    lastImpactTime = -9,
    lastRicochetTime = -9,
    lastEarRingTime = -9,
    lastShellBounceTime = -9,
    lastAlertTime = -9,
    lastStingerTime = -9,
    lastWhizTime = -9;
  const lastVariant: Record<string, number> = {},
    audioApi = { autoIntensity: true };
  const pickVoiceSlot = function pickVoiceSlot(
    pool: Voice[],
    name: string,
    meta: SoundDef,
    now: number,
  ) {
    let ye = null,
      Le = 0,
      ke = null,
      Ue = null;
    for (let ct = 0; ct < pool.length; ct += 1) {
      const De = readDefined(pool[ct]);
      if (De.end <= now) {
        if (!ye) {
          ye = De;
        }
        continue;
      }
      if (De.name === name) {
        Le += 1;
        if (!ke || De.start < ke.start) {
          ke = De;
        }
      }
      if (!Ue || De.pri < Ue.pri || (De.pri === Ue.pri && De.start < Ue.start)) {
        Ue = De;
      }
    }
    return (() => {
      if (Le >= (meta.max || 4)) {
        return ke;
      }
      return (
        ye ??
        (() => {
          if (Ue && Ue.pri <= (meta.pri ?? Number.NaN)) {
            return Ue;
          }
          return null;
        })()
      );
    })();
  };
  const playOneShot = function playOneShot(name: string, optsIn: ShotOpts | null = null): boolean {
    const opts = optsIn ?? {};
    name = eventAliases[name] || name;
    if (opts.surface) {
      if (name === 'impact_concrete') {
        name = impactBySurface[opts.surface] || name;
      } else if (name === 'step_concrete') {
        name = stepBySurface[opts.surface] || name;
      }
    }
    const pe = soundBank[name];
    if (!pe || pe.loop || pe.isIR || !isRunning()) {
      return false;
    }
    let ge = opts.variant;
    if (ge === null || ge === undefined) {
      ge =
        ((lastVariant[name] || 0) +
          1 +
          ((): 0 | 1 => {
            if ((pe.n ?? 0) > 2 && rand() < 0.3) {
              return 1;
            }
            return 0;
          })()) %
        (pe.n ?? 1);
      lastVariant[name] = ge;
    } else {
      ge %= pe.n ?? 1;
    }
    const variant = ge;
    let ye = buffers.get(name + '#' + variant);
    if (!ye) {
      if (musicBus.has(name)) {
        const Ht = audioCtx.currentTime;
        return (
          whenBufferReady(name, variant, (): void => {
            if (audioCtx.currentTime - Ht < 2.5) {
              playOneShot(name, Object.assign({}, opts, { variant }));
            }
          }),
          false
        );
      }
      ye = synthVariant(name, variant);
    }
    const Le = audioCtx.currentTime,
      ke = opts.pos,
      Ue = Boolean(ke) && pe.bus === 'world',
      ct = (() => {
        if (Ue) {
          return voicePools.world;
        }
        return poolFor(pe.bus === 'world' ? 'near' : pe.bus);
      })(),
      De = pickVoiceSlot(ct, name, pe, Le);
    if (!De) {
      return false;
    }
    let it = Le + (opts.delay || 0);
    const gt = De.g.gain;
    gt.cancelScheduledValues(Le);
    if (De.end > Le && De.src) {
      const src = De.src;
      gt.setTargetAtTime(0, Le, 0.004);
      try {
        src.stop(Le + 0.025);
      } catch {
        // scheduling calls throw on a bad time or a source not yet started; the voice is being stolen anyway
      }
      it = Math.max(it, Le + 0.025);
    }
    const Ot = opts.jitter ?? 0.035,
      xn = fxClamp((opts.pitch || 1) * (1 + (rand() * 2 - 1) * Ot), 0.25, 4);
    let occGain = 1;
    if (Ue) {
      const Ht = (() => {
        if (Array.isArray(ke)) {
          return {
            x: ke[0] ?? 0,
            y: ke[1] ?? 0,
            z: ke[2] ?? 0,
          };
        }
        return readPos(ke) ?? { x: 0, y: 0, z: 0 };
      })();
      const pan = De.pan;
      if (!pan) {
        throw new TypeError("Cannot read properties of null (reading 'positionX')");
      }
      const px = Ht.x || 0;
      const py = Ht.y || 0;
      const pz = Ht.z || 0;
      setNodePosition(pan, px, py, pz);
      pan.refDistance = opts.ref || pe.ref || 3;
      pan.rolloffFactor = opts.roll ?? pe.roll ?? 0.6;
      const occluded = isAudioOccluded(px, py, pz);
      if (De.lpf) {
        De.lpf.frequency.value = occluded ? 1650 : 2e4;
      }
      if (occluded) {
        occGain = 0.58;
      }
    }
    gt.setValueAtTime((opts.gain ?? 1) * occGain * (1 - rand() * 0.08), it);
    const $shared = audioCtx.createBufferSource();
    return (
      ($shared.buffer = ye),
      ($shared.playbackRate.value = xn),
      $shared.connect(De.g),
      $shared.addEventListener('ended', (): void => {
        try {
          $shared.disconnect();
        } catch {
          // disconnect() is not expected to throw; guards cleanup in an 'ended' callback
        }
      }),
      $shared.start(it),
      (De.src = $shared),
      (De.start = it),
      (De.end = it + ye.duration / xn + 0.03),
      (De.name = name),
      (De.pri = pe.pri || 0),
      true
    );
  };
  const liveLoops = new Set<LoopVoice>(),
    manualMotorLoops = new Set<LoopVoice>(),
    noop = (): void => {},
    deadLoop: LoopControl = {
      setPos: noop,
      setGain: noop,
      setPitch: noop,
      stop: noop,
      alive: false,
    };
  let manualMotorActive = false;
  const playLoop = function playLoop(name: string, optsIn: ShotOpts | null = null) {
    let opts = optsIn ?? {};
    const pe = soundBank[name];
    if (!pe || !pe.loop) {
      return deadLoop;
    }
    const ge = (name === 'spotter_rotor' || name === 'lurcher_servo') && !opts._auto;
    if (ge && !opts.hrtf) {
      opts = Object.assign({ hrtf: true }, opts);
    }
    const ye: LoopVoice = {
      name: name,
      alive: true,
      audibleTarget: 1,
      audible: 1,
      occ: 0,
      occTarget: 0,
      px: 0,
      py: 0,
      pz: 0,
      gainTarget: opts.gain ?? 1,
      gain: 0,
      pitchTarget: opts.pitch || 1,
      pitch: opts.pitch || 1,
      src: null,
      g: makeGain(0),
      lpf: null,
      pan: null,
      rate: opts.fade || 6,
      setPos(): void {},
      setGain(): void {},
      setPitch(): void {},
      stop(): void {},
    };
    let Le: GainNode | PannerNode = ye.g;
    if (opts.pos) {
      ye.pan = makePanner(Boolean(opts.hrtf));
      ye.pan.refDistance = opts.ref || pe.ref || 3;
      ye.pan.rolloffFactor = opts.roll ?? pe.roll ?? 0.6;
      if (name !== 'sea') {
        ye.lpf = makeOcclusionFilter();
        ye.g.connect(ye.lpf);
        ye.lpf.connect(ye.pan);
      } else {
        ye.g.connect(ye.pan);
      }
      Le = ye.pan;
    }
    connectToBus(Le, opts.bus || (opts.pos ? 'world' : pe.music ? 'music' : 'amb'));
    ye.setPos = (ke: LoopPosIn): void => {
      if (!ye.pan || !ke) {
        return;
      }
      if (Array.isArray(ke)) {
        const posX = ke[0];
        const posY = ke[1];
        const posZ = ke[2];
        if (typeof posX !== 'number' || typeof posY !== 'number' || typeof posZ !== 'number') {
          return;
        }
        ye.px = posX;
        ye.py = posY;
        ye.pz = posZ;
      } else {
        ye.px = ke.x || 0;
        ye.py = ke.y || 0;
        ye.pz = ke.z || 0;
      }
      if (Number.isFinite(ye.px + ye.py + ye.pz)) {
        setNodePosition(ye.pan, ye.px, ye.py, ye.pz);
      }
    };
    ye.setGain = (ke: number): void => {
      ye.gainTarget = Math.max(0, ke || 0);
    };
    ye.setPitch = (ke: number): void => {
      ye.pitchTarget = fxClamp(ke || 1, 0.25, 4);
    };
    ye.stop = (ke?: number): void => {
      if (!ye.alive) {
        return;
      }
      ye.alive = false;
      liveLoops.delete(ye);
      manualMotorLoops.delete(ye);
      const Ue = ke ?? 0.18,
        ct = audioCtx.currentTime;
      try {
        ye.g.gain.setValueAtTime(ye.gain, ct);
        ye.g.gain.linearRampToValueAtTime(0, ct + Ue);
        if (ye.src) {
          ye.src.stop(ct + Ue + 0.03);
        }
      } catch {
        // scheduling calls throw on a bad time or a source not yet started; the fade-out is best-effort
      }
      setTimeout(
        (): void => {
          try {
            if (ye.src) {
              ye.src.disconnect();
            }
            ye.g.disconnect();
            if (ye.lpf) {
              ye.lpf.disconnect();
            }
            if (ye.pan) {
              ye.pan.disconnect();
            }
          } catch {
            // disconnect() is not expected to throw; guards deferred cleanup in a timer
          }
        },
        (Ue + 0.3) * 1e3,
      );
    };
    if (opts.pos) {
      ye.setPos(opts.pos);
    }
    const startLoopSource = (ke: AudioBuffer): void => {
      if (!ye.alive || ye.src) {
        return;
      }
      const Ue = audioCtx.createBufferSource();
      Ue.buffer = ke;
      Ue.loop = true;
      Ue.playbackRate.value = ye.pitch;
      Ue.connect(ye.g);
      Ue.start(0, opts.offset ?? rand() * ke.duration);
      ye.src = Ue;
    };
    whenBufferReady(name, 0, (ke: AudioBuffer): void => {
      if (!ye.alive) {
        return;
      }
      if (isRunning()) {
        startLoopSource(ke);
      } else {
        pendingLoopStarts.push(() => startLoopSource(ke));
      }
    });
    liveLoops.add(ye);
    if (ge && (manualMotorLoops.add(ye), !manualMotorActive)) {
      manualMotorActive = true;
      for (const ke of enemyTracks.keys()) {
        untrackEnemy(ke);
      }
    }
    return ye;
  };
  const pendingLoopStarts: Array<() => void> = [];
  const flushPendingLoops = function flushPendingLoops(): void {
    if (!isRunning() || pendingLoopStarts.length === 0) {
      return;
    }
    const queue = pendingLoopStarts.splice(0);
    for (const startFn of queue) {
      startFn();
    }
  };
  const musicBed: MusicBed = { playing: false, layers: {} };
  const startMusicBeds = function startMusicBeds(): void {
    if (musicBed.playing || !isRunning()) {
      return;
    }
    for (const he of fxTime) {
      if (!buffers.has(he + '#0')) {
        return;
      }
    }
    const te = audioCtx.currentTime + 0.08;
    for (const he of fxTime) {
      const pe = makeGain(0),
        ge = audioCtx.createBufferSource();
      ge.buffer = buffers.get(he + '#0') ?? null;
      ge.loop = true;
      ge.connect(pe);
      pe.connect(buses.music);
      ge.start(te);
      musicBed.layers[he] = { g: pe, rand: ge, bufCount: 0, c: 0 };
    }
    musicBed.playing = true;
    musicBed.startTime = te;
  };
  /**
   * Stem mix [bed, pulse, perc, cello, signal] (fx-synth/music.ts, order of fxTime). Calm play keeps the static bed
   * and the signal motif; tension brings in the pulse and cello; combat adds the steel percussion and drops the motif.
   */
  const musicMixForState = function musicMixForState(state: number): readonly number[] {
    if (gameState === 'title') return [0.8, 0, 0, 0.35, 0.8];
    if (gameState === 'intro') return [0.75, 0.15, 0, 0.3, 0.6];
    if (gameState === 'dead') return [0.6, 0, 0, 0, 0];
    if (gameState === 'complete') return [0.55, 0, 0, 0.5, 0.5];
    return [
      0.55 + 0.25 * state,
      fxParamV(0.1, 0.55, state) * 0.9,
      fxParamV(0.45, 0.85, state) * 0.95,
      fxParamV(0.3, 0.9, state) * 0.75,
      (1 - fxParamV(0.15, 0.45, state)) * 0.5,
    ];
  };
  /** Mix target held until the next bar line (horizontal changes land on the grid, as interactive scores do). */
  let musicTarget: readonly number[] = [0, 0, 0, 0, 0];
  let musicTargetBar = -1;
  let musicTargetState = '';
  let musicTargetIntensity = 0;
  /** Seconds until the next eighth note of the running score (0 when the score is not running). */
  const toNextEighth = (): number => {
    if (!musicBed.playing || musicBed.startTime === undefined) return 0;
    const e = fxMusic.eighth;
    const into = (audioCtx.currentTime - musicBed.startTime) % e;
    return into < 0 ? -into : (e - into) % e;
  };
  function onBufferReadyHook(name: string): void {
    if (soundBank[name]?.music) {
      startMusicBeds();
    }
  }
  const ambientLoops = {
    rain: playLoop('rain', { gain: 0, fade: 2 }),
    rainIn: playLoop('rain_interior', { gain: 0, fade: 2 }),
    wind: playLoop('wind', { gain: 0, fade: 2 }),
    sea: playLoop('sea', { gain: 0, pos: [33, -1, 0], fade: 2, bus: 'amb' }),
  };
  let windGust = 0.4,
    windGustTarget = 0.4,
    windGustTimer = 2;
  const ambientTimers = {
    fog: 14 + rand() * 14,
    seagull: 5 + rand() * 8,
    hal: 4 + rand() * 6,
    bang: 20 + rand() * 25,
  };
  const tickAmbientOneShots = function tickAmbientOneShots(te: number, he: number): void {
    const pe = 1 - 0.7 * interiorMix;
    if ((ambientTimers.fog -= te) <= 0) {
      ambientTimers.fog = 40 + rand() * 30;
      const ge = listenerPos.z + (rand() * 2 - 1) * 250;
      playOneShot('foghorn', {
        pos: [listenerPos.x + 320, 8, ge],
        ref: 400,
        gain: 0.34 * he * pe,
        pitch: ((): 1 | 0.89 => {
          if (rand() < 0.3) {
            return 0.89;
          }
          return 1;
        })(),
        jitter: 0.01,
      });
    }
    if ((ambientTimers.seagull -= te) <= 0) {
      ambientTimers.seagull = 9 + rand() * 16;
      const ge = rand() * 6.283,
        ye = 35 + rand() * 50;
      playOneShot('seagull_cry', {
        pos: [
          listenerPos.x + Math.cos(ge) * ye,
          14 + rand() * 18,
          listenerPos.z + Math.sin(ge) * ye,
        ],
        ref: ye,
        roll: 1,
        gain: (0.16 + rand() * 0.16) * he * pe,
        jitter: 0.1,
      });
    }
    if ((ambientTimers.hal -= te) <= 0) {
      ambientTimers.hal = 6 + rand() * 11;
      playOneShot('halyard', {
        pos: [29 + rand() * 8, 3 + rand() * 6, -8 + rand() * 32],
        ref: 16,
        roll: 0.5,
        gain: (0.3 + rand() * 0.3) * he * pe,
        jitter: 0.08,
      });
    }
    if ((ambientTimers.bang -= te) <= 0) {
      ambientTimers.bang = 28 + rand() * 34;
      const ge = 1.6 + rand() * 3.2;
      playOneShot('container_bang', {
        pos: [listenerPos.x + Math.cos(ge) * 150, 4, listenerPos.z + Math.sin(ge) * 150],
        ref: 150,
        gain: (0.2 + rand() * 0.16) * he * pe,
        jitter: 0.12,
      });
    }
  };
  const enemyTracks = new Map<AudioEnemy, TrackState>();
  let rankTimer = 0;
  const trackEnemy = function trackEnemy(te: unknown): void {
    const enemy = asEnemy(te);
    if (!enemy || manualMotorActive || enemyTracks.has(enemy) || enemy.alive === false) {
      return;
    }
    const pos = enemy.pos;
    enemyTracks.set(enemy, {
      loadBuffer: null,
      type: enemy.type === 'lurcher' ? 'lurcher' : 'spotter',
      lx: pos ? pos.x : 0,
      ly: pos ? pos.y : 0,
      lz: pos ? pos.z : 0,
      d: 1e9,
      tune: 0.96 + rand() * 0.1,
      speed: 0,
    });
  };
  function untrackEnemy(te: unknown): void {
    const enemy = asEnemy(te);
    if (!enemy) {
      return;
    }
    const he = enemyTracks.get(enemy);
    if (!he) {
      return;
    }
    if (he.h) {
      he.h.stop(0.12);
    }
    enemyTracks.delete(enemy);
  }
  const loopRank: LoopVoice[] = [];
  const trackRank: TrackState[] = [];
  const updateSpatialLoops = function updateSpatialLoops(te: number): void {
    rankTimer -= te;
    if (rankTimer <= 0 && manualMotorActive) {
      rankTimer = 0.25;
      loopRank.length = 0;
      for (const he of manualMotorLoops) {
        he.d = Math.hypot(he.px - listenerPos.x, he.py - listenerPos.y, he.pz - listenerPos.z);
        loopRank.push(he);
      }
      loopRank.sort((he, pe): number => (he.d ?? 0) - (pe.d ?? 0));
      for (let he = 0; he < loopRank.length; he += 1) {
        const voice = loopRank[he];
        if (voice) {
          voice.audibleTarget = ((): 0 | 1 => {
            if (he < 6 && (voice.d ?? 0) < 90) {
              return 1;
            }
            return 0;
          })();
        }
      }
    }
    if (rankTimer <= 0) {
      rankTimer = 0.25;
      const he = ctx.enemies?.['list'];
      if (Array.isArray(he)) {
        for (let pe = 0; pe < he.length; pe += 1) {
          const ge = asEnemy(he[pe]);
          if (ge && ge.alive !== false && !enemyTracks.has(ge)) {
            trackEnemy(ge);
          }
        }
      }
      trackRank.length = 0;
      for (const [pe, ge] of enemyTracks) {
        if (pe.alive === false || (Array.isArray(he) && he.indexOf(pe) < 0)) {
          untrackEnemy(pe);
          continue;
        }
        const ye = pe.pos;
        if (ye) {
          ge.d = Math.hypot(ye.x - listenerPos.x, ye.y - listenerPos.y, ye.z - listenerPos.z);
          trackRank.push(ge);
        }
      }
      trackRank.sort((pe, ge): number => pe.d - ge.d);
      for (let pe = 0; pe < trackRank.length; pe += 1) {
        const ge = trackRank[pe];
        if (!ge) {
          continue;
        }
        const ye = pe < 6 && ge.d < 90;
        if (ye && !ge.h) {
          ge.h = playLoop(ge.type === 'spotter' ? 'spotter_rotor' : 'lurcher_servo', {
            pos: [ge.lx, ge.ly, ge.lz],
            gain: 0,
            hrtf: true,
            fade: 5,
            _auto: true,
          });
        } else {
          if (!ye && ge.h) {
            ge.h.stop(0.25);
            ge.h = null;
          }
        }
      }
    }
    for (const [he, pe] of enemyTracks) {
      const ge = he.pos;
      if (ge) {
        if (te > 0) {
          const ye = Math.hypot(ge.x - pe.lx, ge.y - pe.ly, ge.z - pe.lz) / te;
          pe.speed = pe.speed + (Math.min(ye, 30) - pe.speed) * Math.min(1, te * 5);
        }
        pe.lx = ge.x;
        pe.ly = ge.y;
        pe.lz = ge.z;
        if (pe.h) {
          const voice = pe.h;
          const rate = pe.speed;
          voice.setPos(ge);
          if (pe.type === 'spotter') {
            voice.setGain(1);
            voice.setPitch(pe.tune * (0.94 + 0.3 * fxClamp(rate / 10, 0, 1)));
          } else {
            const ye = fxClamp(rate / 3, 0, 1);
            voice.setGain(0.3 + 0.5 * ye);
            voice.setPitch(pe.tune * (0.88 + 0.3 * ye));
          }
        }
      }
    }
  };
  let relayHums: RelayHum[] = [];
  const objectivePos = function objectivePos(
    value: unknown,
  ): { x: number; y: number; z: number } | null {
    const rec = asRecord(value);
    const pos = asRecord(rec?.['pos']);
    if (!pos) {
      return null;
    }
    const posX = pos['x'];
    const posY = pos['y'];
    const posZ = pos['z'];
    return {
      x: typeof posX === 'number' ? posX : Number.NaN,
      y: typeof posY === 'number' ? posY : 0,
      z: typeof posZ === 'number' ? posZ : Number.NaN,
    };
  };
  const startRelayHums = function startRelayHums(): void {
    for (const he of relayHums) {
      readDefined(he.h).stop(0.2);
    }
    relayHums = [];
    const te = ctx.level?.['objectives'];
    if (!Array.isArray(te)) {
      return;
    }
    te.forEach((item, pe): void => {
      const he = asRecord(item);
      const pos = objectivePos(item);
      if (!he || !pos) {
        return;
      }
      const py = (pos.y || 0) + 1.2;
      relayHums.push({
        id: he['id'],
        index: pe,
        pos: { x: pos.x, y: py, z: pos.z },
        h: playLoop('relay_hum', {
          pos: [pos.x, py, pos.z],
          gain: 0.9,
        }),
      });
    });
  };
  const cutRelayHum = function cutRelayHum(raw: unknown): void {
    const te = asRecord(raw) ?? {};
    const id = te['id'];
    const index = te['index'];
    let he = relayHums.findIndex((pe): boolean => id !== null && pe.id === id);
    if (he < 0 && index !== null) {
      he = relayHums.findIndex((pe): boolean => pe.index === index);
    }
    if (he >= 0) {
      const pe = relayHums[he];
      if (!pe) {
        return;
      }
      readDefined(pe.h).stop(0.08);
      relayHums.splice(he, 1);
      playOneShot('relay_cut', { pos: pe.pos, gain: 1 });
    } else {
      playOneShot('relay_cut', { gain: 0.8 });
    }
  };
  const posOf = (te: unknown) => readPos(te);
  const playRifleTail = function playRifleTail(te: number): void {
    const he = interiorMix;
    if (he < 0.95) {
      playOneShot('rifle_tail_out', { gain: te * (1 - he), jitter: 0.03 });
    }
    if (he > 0.05) {
      playOneShot('rifle_tail_in', { gain: te * he, jitter: 0.03 });
    }
    lastTailTime = audioCtx.currentTime;
  };
  const onGameEvent = (te: GameEventName, he: (ev: AudioEvent) => void): void => {
    if (events?.on) {
      events.on(te, (pe): void => {
        try {
          he(asAudioEvent(pe));
        } catch (ge: unknown) {
          log.error(`[audio] ${te}`, ge);
        }
      });
    }
  };
  onGameEvent(GameEvents.WeaponFire, (fireEv: AudioEvent): void => {
    shotVariant = (shotVariant + 1) & 3;
    // Each weapon has its own sample, so the event's shotPitch is only a small trim.
    const pitch = typeof fireEv.shotPitch === 'number' ? fireEv.shotPitch : 1;
    const gain = typeof fireEv.shotGain === 'number' ? fireEv.shotGain : 1;
    const shot =
      (typeof fireEv.weaponId === 'string' ? WEAPON_SHOTS[fireEv.weaponId] : undefined) ??
      DEFAULT_SHOT;
    playOneShot(
      shot.sound,
      fireEv.suppressed
        ? { variant: shotVariant, gain: 0.35 * gain, pitch: 0.8 * pitch, jitter: 0.012 }
        : { variant: shotVariant, gain, pitch, jitter: 0.012 },
    );
    const te = audioCtx.currentTime;
    lastShotTime = te;
    lastShotTail = shot.tail;
    if (te - lastTailTime > 0.28) {
      playRifleTail(shot.tail);
    }
    musicDuck = Math.min(musicDuck, 0.55);
    if (combatHeat > 0.3) {
      combatHeat = Math.min(1, combatHeat + 0.015);
    }
  });
  onGameEvent(GameEvents.WeaponDry, (): boolean => playOneShot('rifle_dry', { gain: 0.9 }));
  onGameEvent(GameEvents.WeaponReload, (te: AudioEvent): void => {
    const pitch = typeof te.reloadPitch === 'number' ? te.reloadPitch : 1;
    if (te.phase === 'magout') {
      playOneShot('reload_magout', { pitch });
    } else if (te.phase === 'magin') {
      playOneShot('reload_magin', { pitch });
    } else if (te.phase === 'bolt') {
      playOneShot('reload_bolt', { pitch });
    } else if (te.phase === 'cycle') {
      playOneShot('bolt_cycle', { pitch });
    } else if (te.phase === 'start') {
      playOneShot('jump', { gain: 0.5, pitch: 1.3 * pitch });
    }
  });
  onGameEvent(GameEvents.WeaponEquip, (te: AudioEvent): boolean =>
    te.phase === 'draw'
      ? playOneShot('reload_bolt', { gain: 0.35, pitch: 1.25 })
      : playOneShot('jump', { gain: 0.3, pitch: 1.05 }),
  );
  // Ammunition picked up: metal sound on cartridges; medical kit: soft on buttons
  onGameEvent(GameEvents.Pickup, (te: AudioEvent): boolean =>
    te.kind === 'med'
      ? playOneShot('reload_bolt', { gain: 0.5, pitch: 1.35 })
      : playOneShot('reload_magin', { gain: 0.9, pitch: 0.92 }),
  );
  // Cut-off mode: a click from the slow-motion
  onGameEvent(GameEvents.WeaponFireMode, (): boolean =>
    playOneShot('rifle_dry', { gain: 0.55, pitch: 1.45 }),
  );
  // EMP: Battery of currents
  onGameEvent(GameEvents.EmpBlast, (te: AudioEvent): boolean =>
    playOneShot('relay_cut', { pos: te.pos as never, gain: 1, pitch: 1.5 }),
  );
  onGameEvent(GameEvents.WeaponLaunch, (): boolean =>
    playOneShot('rifle_dry', { gain: 1, pitch: 0.55 }),
  );
  onGameEvent(GameEvents.WeaponMelee, (): boolean =>
    playOneShot('jump', { gain: 0.9, pitch: 1.2 }),
  );
  onGameEvent(GameEvents.ShellBounce, (te: AudioEvent): void => {
    const he = audioCtx.currentTime;
    if (!(he - lastShellBounceTime < 0.04)) {
      lastShellBounceTime = he;
      ((): boolean => {
        if (te.surface === 'water') {
          return playOneShot('impact_water', {
            pos: posOf(te.pos),
            gain: 0.25,
            pitch: 1.7,
          });
        }
        return playOneShot('shell_bounce', {
          pos: posOf(te.pos),
          gain: te.surface === 'metal' ? 1 : 0.8,
          pitch: te.surface === 'metal' ? 1.12 : 1,
        });
      })();
    }
  });
  onGameEvent(
    GameEvents.Impact,
    (te: {
      point?: unknown;
      surface?: unknown;
      enemy?: unknown;
      part?: unknown;
      from?: unknown;
      dir?: unknown;
    }): void => {
      const he = audioCtx.currentTime;
      if (he - lastImpactTime < 0.022) {
        return;
      }
      lastImpactTime = he;
      const pe = posOf(te.point),
        ge = typeof te.surface === 'string' ? te.surface : '';
      if (te.enemy) {
        playOneShot('impact_enemy', {
          pos: pe,
          gain: te.part === 'weak' ? 1 : 0.85,
          pitch: te.part === 'weak' ? 1.25 : 1,
        });
        return;
      }
      const ye = readPos(te.dir);
      if (te.from === 'enemy' && pe && ye && he - lastWhizTime > 0.09) {
        const Le = ye.x * ye.x + ye.y * ye.y + ye.z * ye.z || 1,
          ke =
            ((listenerPos.x - pe.x) * ye.x +
              (listenerPos.y - pe.y) * ye.y +
              (listenerPos.z - pe.z) * ye.z) /
            Le;
        if (ke < -1.5) {
          const Ue = pe.x + ye.x * ke,
            ct = pe.y + ye.y * ke,
            De = pe.z + ye.z * ke,
            it = Math.hypot(listenerPos.x - Ue, listenerPos.y - ct, listenerPos.z - De);
          if (it < 3.2) {
            lastWhizTime = he;
            playOneShot('whiz', {
              pos: { x: Ue, y: ct, z: De },
              gain: fxClamp(1.15 - it / 3.5, 0.3, 1),
              jitter: 0.1,
            });
          }
        }
      }
      playOneShot(impactBySurface[ge] || 'impact_concrete', {
        pos: pe,
        gain: te.from === 'enemy' ? 0.8 : 0.9,
        pitch: ge === 'dirt' ? 0.8 : ge === 'rubber' ? 0.7 : 1,
        jitter: 0.07,
      });
      if (
        he - lastRicochetTime > 0.22 &&
        ((ge === 'metal' && rand() < 0.24) || (ge === 'concrete' && rand() < 0.07))
      ) {
        lastRicochetTime = he;
        playOneShot('ricochet', {
          pos: pe,
          gain: 0.75,
          delay: 0.012,
          jitter: 0.12,
        });
      }
    },
  );
  onGameEvent(
    GameEvents.PlayerStep,
    (te: { surface?: unknown; pos?: unknown; sprint?: unknown }): void => {
      let he = typeof te.surface === 'string' ? te.surface : 'concrete';
      try {
        const pos = readPos(te.pos);
        const isPuddle = ctx.ground?.['isPuddle'];
        if (
          pos &&
          typeof isPuddle === 'function' &&
          (isPuddle as (x: number, z: number) => boolean)(pos.x, pos.z)
        ) {
          he = 'water';
        }
      } catch (error) {
        log.errorOnce('audio: footstep surface', error);
      }
      playOneShot(stepBySurface[he] || 'step_concrete', {
        gain: (te.sprint ? 0.8 : 0.55) * (he === 'water' ? 0.9 : 1),
        pitch: (te.sprint ? 1.05 : 1) * (he === 'wood' ? 1.18 : 1),
        jitter: 0.06,
      });
    },
  );
  onGameEvent(GameEvents.PlayerJump, (): boolean => playOneShot('jump', { gain: 0.8 }));
  onGameEvent(GameEvents.PlayerLand, (te: { speed?: unknown; surface?: unknown }): void => {
    const he = fxClamp(0.35 + (Math.abs(Number(te.speed)) || 4) / 10, 0.35, 1),
      surface = typeof te.surface === 'string' ? te.surface : '';
    playOneShot('land', { gain: he });
    if (surface === 'water' || surface === 'metal') {
      playOneShot(stepBySurface[surface] || 'step_concrete', {
        gain: he * 0.8,
        pitch: 0.9,
      });
    }
  });
  onGameEvent(GameEvents.PlayerHit, (te: AudioEvent): void => {
    const he = Number(te.amount) || 10,
      pe = audioCtx.currentTime;
    playOneShot('hurt', {
      gain: fxClamp(0.5 + he / 40, 0.5, 1),
      jitter: 0.08,
    });
    if (he >= 6 && pe - lastEarRingTime > 1.8) {
      lastEarRingTime = pe;
      playOneShot('ear_ring', {
        gain: fxClamp(he / 28, 0.3, 1),
        jitter: 0.02,
      });
    }
    muffle = Math.max(muffle, fxClamp(he / 40, 0.2, 0.7));
    combatHeat = Math.min(1, Math.max(combatHeat, 0.6) + 0.15);
  });
  onGameEvent(GameEvents.PlayerDead, (): void => {
    if (audioCtx.currentTime - lastStingerTime > 1) {
      lastStingerTime = audioCtx.currentTime;
      playOneShot('death', { gain: 1, jitter: 0 });
    }
    muffle = 1;
  });
  onGameEvent(GameEvents.EnemySpawn, (te: AudioEvent): void => {
    trackEnemy(te.enemy);
  });
  onGameEvent(GameEvents.EnemyAlert, (te: AudioEvent): void => {
    combatHeat = Math.max(combatHeat, 0.6);
    const he = audioCtx.currentTime;
    if (he - lastAlertTime < 0.12) {
      return;
    }
    lastAlertTime = he;
    const pe = asEnemy(te.enemy) ?? {};
    playOneShot('alert', {
      pos: posOf(pe.pos) ?? posOf(te.pos),
      variant: pe.type === 'lurcher' ? 1 : 0,
      gain: 0.9,
    });
  });
  onGameEvent(GameEvents.EnemyFire, (te: AudioEvent): void => {
    const enemy = asEnemy(te.enemy);
    const he = (() => {
      if (te.type) {
        return te.type;
      }
      return enemy?.type;
    })();
    const pe =
      posOf(te.pos) ??
      (() => {
        if (enemy) {
          return posOf(enemy.pos);
        }
        return null;
      })();
    playOneShot(he === 'lurcher' ? 'lurcher_fire' : 'spotter_fire', {
      pos: pe,
      gain: 1,
      jitter: 0.04,
    });
    combatHeat = Math.min(1, Math.max(combatHeat, 0.6) + 0.05);
  });
  onGameEvent(GameEvents.EnemyStep, (te: AudioEvent): void => {
    if (te.crash) {
      playOneShot('lurcher_step', { pos: posOf(te.pos), gain: 1, pitch: 0.72 });
      playOneShot('impact_metal', { pos: posOf(te.pos), gain: 0.8, pitch: 0.55 });
      return;
    }
    if (te.type !== 'spotter') {
      playOneShot('lurcher_step', {
        pos: posOf(te.pos),
        gain: fxClamp(0.6 + (Number(te.speed) || 2) * 0.1, 0.6, 1) * enemyStepGain,
        jitter: 0.06,
      });
    }
  });
  onGameEvent(GameEvents.EnemyTelegraph, (te: AudioEvent): void => {
    const he = asEnemy(te.enemy) ?? {};
    const pe = (() => {
      if (te.type) {
        return te.type;
      }
      return he.type;
    })();
    const ge = fxClamp(Number(te.time) || runVariations.telegraph.spotterTelegraphSec, 0.15, 1.8);
    const teleGain = te.melee
      ? runVariations.telegraph.audioMeleeGain
      : runVariations.telegraph.audioGain;
    playOneShot('telegraph', {
      pos: posOf(te.pos) ?? posOf(he.pos),
      variant: pe === 'lurcher' ? 1 : 0,
      pitch: 0.55 / ge,
      gain: teleGain,
      jitter: 0,
    });
    combatHeat = Math.max(combatHeat, 0.6);
  });
  onGameEvent(GameEvents.EnemyMelee, (te: AudioEvent): void => {
    const enemy = asEnemy(te.enemy);
    const he =
      posOf(te.pos) ??
      (() => {
        if (enemy) {
          return posOf(enemy.pos);
        }
        return null;
      })();
    playOneShot('lurcher_step', { pos: he, gain: 1, pitch: 0.8 });
    playOneShot('impact_metal', { pos: he, gain: 0.9, pitch: 0.7 });
    playOneShot('hurt', { gain: 0.6 });
  });
  onGameEvent(GameEvents.EnemyKilled, (te: AudioEvent): void => {
    const he = asEnemy(te.enemy);
    const pe = (() => {
      if (te.type) {
        return te.type;
      }
      return he?.type;
    })();
    const ge =
      posOf(te.pos) ??
      (() => {
        if (he) {
          return posOf(he.pos);
        }
        return null;
      })();
    if (he) {
      untrackEnemy(he);
    }
    playOneShot(pe === 'lurcher' ? 'lurcher_die' : 'spotter_die', {
      pos: ge,
      gain: 1,
      jitter: 0.05,
    });
  });
  onGameEvent(GameEvents.Explosion, (te: AudioEvent): void => {
    const he = fxClamp(Number(te.size) || 1, 0.3, 3),
      pe = posOf(te.pos);
    playOneShot('explosion', {
      pos: pe,
      gain: fxClamp(0.6 + 0.25 * he, 0.5, 1.1),
      pitch: fxClamp(1.12 - 0.1 * he, 0.8, 1.15),
      jitter: 0.04,
    });
    if (pe) {
      const ge = Math.hypot(pe.x - listenerPos.x, pe.y - listenerPos.y, pe.z - listenerPos.z);
      muffle = Math.max(muffle, fxClamp(1 - (ge - 5) / 10, 0, 0.8));
    }
    combatHeat = Math.max(combatHeat, 0.6);
    musicDuck = Math.min(musicDuck, 0.4);
  });
  onGameEvent(GameEvents.ObjectiveDone, (te: AudioEvent): void => {
    cutRelayHum(te);
    playOneShot('objective', { delay: toNextEighth() + fxMusic.eighth, gain: 1, jitter: 0 });
  });
  onGameEvent(GameEvents.ObjectiveAll, (): boolean =>
    playOneShot('objective_all', {
      delay: toNextEighth() + fxMusic.eighth * 6,
      gain: 1,
      jitter: 0,
    }),
  );
  const playExtractionStinger = (): void => {
    const te = audioCtx.currentTime;
    if (te - lastStingerTime > 6) {
      lastStingerTime = te;
      playOneShot('complete', { delay: toNextEighth(), gain: 1, jitter: 0 });
    }
  };
  onGameEvent(GameEvents.ExtractionReached, playExtractionStinger);
  const radioDsp = createRadioDsp(audioCtx, pauseFadeGain, rand);
  let radioDuck = 1;
  onGameEvent(GameEvents.Thunder, (te: AudioEvent): void => {
    const he = fxClamp(te.intensity !== null ? Number(te.intensity) : 0.6, 0.1, 1);
    playOneShot('thunder', {
      variant: he > 0.6 ? 1 : 0,
      delay: 0.5 + (1 - he) * 2 + rand() * 0.6,
      gain: 0.35 + 0.65 * he,
      jitter: 0.1,
    });
    radioDsp.pulseInterference(0.55 + 0.45 * he);
  });
  onGameEvent(GameEvents.PlayerHit, (te: AudioEvent): void => {
    const dmg = Number(te.amount) || 10;
    radioDsp.pulseInterference(fxClamp(dmg / 35, 0.3, 0.9));
  });
  onGameEvent(GameEvents.UiClick, (): boolean => playOneShot('ui_click'));
  onGameEvent(GameEvents.UiHover, (): boolean => playOneShot('ui_hover'));
  /** The number of times the enemy's footsteps is down. */
  let enemyStepGain = 1;
  const radio = createRadioController(radioDsp, (): number => volume);
  onGameEvent(GameEvents.RadioLine, (te: AudioEvent): void => {
    radio.handleRadioLine(te, isPaused);
  });
  onGameEvent(GameEvents.GameState, (te: AudioEvent): void => {
    radio.handleGameState(te.state);
    const he = gameState;
    gameState = typeof te.state === 'string' && te.state ? te.state : gameState;
    if (gameState === 'playing' && he !== 'paused') {
      combatHeat = 0;
      muffle = 0;
      startRelayHums();
      for (const pe of enemyTracks.keys()) {
        if (pe.alive === false) {
          untrackEnemy(pe);
        }
      }
    }
    if (gameState === 'complete') {
      playExtractionStinger();
    }
    if (gameState === 'paused') {
      isPaused = true;
    } else {
      if (he === 'paused') {
        isPaused = false;
      }
    }
  });
  const resumeAudio = function resumeAudio(): void {
    unlocked = true;
    if (audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
      try {
        const te = audioCtx.resume();
        void Promise.resolve(te).catch((): void => {});
      } catch {
        // resume() can throw before a user gesture; the next gesture retries
      }
    }
  };
  // Minify idiom: typeof window < 'u' ⇔ window is defined.
  if (typeof window < 'u' && !shared) {
    const te = (): void => {
      resumeAudio();
      if (isRunning()) {
        for (const he of ['pointerdown', 'keydown', 'touchend', 'mousedown']) {
          window.removeEventListener(he, te, true);
        }
      }
    };
    for (const he of ['pointerdown', 'keydown', 'touchend', 'mousedown']) {
      window.addEventListener(he, te, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', (): void => {
      try {
        if (document.hidden) {
          void audioCtx.suspend();
        } else if (unlocked) {
          void audioCtx.resume();
        }
      } catch {
        // suspend()/resume() can throw on a closed context; nothing to recover
      }
    });
  }
  const updateListener = function updateListener(frameDt: number): void {
    frameDt = Math.min(Math.max(frameDt || 0, 0), 0.25);
    const he = ctx.camera,
      pe = audioCtx.listener;
    if (he && he.matrixWorld) {
      const De = he.matrixWorld.elements;
      listenerPos.x = De[12];
      listenerPos.y = De[13];
      listenerPos.z = De[14];
      if (Number.isFinite(listenerPos.x + listenerPos.y + listenerPos.z + De[8] + De[4])) {
        ((): number | void => {
          if (pe.positionX) {
            return (
              (pe.positionX.value = listenerPos.x),
              (pe.positionY.value = listenerPos.y),
              (pe.positionZ.value = listenerPos.z),
              (pe.forwardX.value = -De[8]),
              (pe.forwardY.value = -De[9]),
              (pe.forwardZ.value = -De[10]),
              (pe.upX.value = De[4]),
              (pe.upY.value = De[5]),
              (pe.upZ.value = De[6])
            );
          }
          return (
            pe.setPosition(listenerPos.x, listenerPos.y, listenerPos.z),
            pe.setOrientation(-De[8], -De[9], -De[10], De[4], De[5], De[6])
          );
        })();
      }
    }
    const ge = readBoxes(ctx.level?.['interiorBoxes']);
    if (ge.length) {
      let De = 0;
      for (let it = 0; it < ge.length; it += 1) {
        const gt = ge[it];
        if (
          gt &&
          gt.min &&
          gt.max &&
          listenerPos.x > gt.min.x &&
          listenerPos.x < gt.max.x &&
          listenerPos.y > gt.min.y - 0.5 &&
          listenerPos.y < gt.max.y &&
          listenerPos.z > gt.min.z &&
          listenerPos.z < gt.max.z
        ) {
          De = 1;
          break;
        }
      }
      interiorTarget = De;
    }
    const ye = (De: number): number => 1 - Math.exp(-frameDt * De);
    interiorMix += (interiorTarget - interiorMix) * ye(3);
    outdoorSend.gain.value = 1 - 0.9 * interiorMix;
    indoorSend.gain.value = interiorMix;
    if (!isRunning()) {
      return;
    }
    flushPendingLoops();
    startMusicBeds();
    const Le = audioCtx.currentTime;
    if (lastShotTime > lastTailTime + 0.02 && Le - lastShotTime > 0.1) {
      playRifleTail(0.9 * lastShotTail);
    }
    const ke = gameState === 'playing' || gameState === 'intro';
    ambienceLevel +=
      ((isPaused ? 0 : gameState === 'title' ? 0.6 : gameState === 'dead' ? 0.7 : 1) -
        ambienceLevel) *
      ye(1.2);
    pauseFade += ((isPaused ? 0 : 1) - pauseFade) * ye(12);
    pauseFadeGain.gain.value = pauseFade;
    muffle += ((gameState === 'dead' ? 0.85 : 0) - muffle) * ye(gameState === 'dead' ? 3 : 0.9);
    muffleFilter.frequency.value = 2e4 * 0.03 ** fxClamp(muffle, 0, 1);
    masterVolumeGain.gain.value = volume;
    if ((windGustTimer -= frameDt) <= 0) {
      windGustTimer = 3 + rand() * 6;
      windGustTarget = 0.12 + rand() * 0.88;
    }
    windGust += (windGustTarget - windGust) * ye(0.5);
    radioDuck += ((radioDsp.isActive() ? 0.56 : 1) - radioDuck) * ye(6);
    const stormDuck = 0.78 + 0.22 * radioDuck;
    ambientLoops.rain.setGain(ambienceLevel * (1 - 0.93 * interiorMix) * 0.95 * stormDuck);
    ambientLoops.rainIn.setGain(ambienceLevel * interiorMix * 0.95 * stormDuck);
    ambientLoops.wind.setGain(
      ambienceLevel * (0.3 + 0.7 * windGust) * (1 - 0.65 * interiorMix) * 0.75 * stormDuck,
    );
    ambientLoops.wind.setPitch(0.9 + 0.25 * windGust);
    ambientLoops.sea.setGain(ambienceLevel * (1 - 0.5 * interiorMix) * 1 * stormDuck);
    // Waves outside the dock line 3 m, follow the listeners along the dock, and the range follows the map (world/levels Instruction)
    ambientLoops.sea.setPos([
      seaTerrain.quayX + 3,
      -1,
      fxClamp(listenerPos.z, seaTerrain.min[1] + 2, seaTerrain.max[1] - 4),
    ]);
    if (!isPaused && (ke || gameState === 'title' || gameState === 'complete')) {
      tickAmbientOneShots(frameDt, gameState === 'title' ? 0.7 : 1);
    }
    if (!isPaused) {
      updateSpatialLoops(frameDt);
    }
    combatHeat = Math.max(0, combatHeat - frameDt * (enemyTracks.size ? 0.045 : 0.14));
    const ct = ((): number => {
      if (ke || isPaused) {
        return Math.max(intensityFloor, audioApi.autoIntensity ? Math.max(0.15, combatHeat) : 0);
      }
      return 0;
    })();
    musicIntensity += (ct - musicIntensity) * ye(2);
    musicDuck += (1 - musicDuck) * ye(3.5);
    musicDuckGain.gain.value = musicDuck * radioDuck * (isPaused ? 0.45 : 1);
    if (musicBed.playing) {
      const bar = Math.floor((audioCtx.currentTime - (musicBed.startTime ?? 0)) / fxMusic.bar);
      // New targets only on a bar line; a change of game state (death, title, debrief) answers at once
      // A sharp rise (combat breaking out) does not wait for the bar line either
      if (
        bar !== musicTargetBar ||
        gameState !== musicTargetState ||
        musicIntensity - musicTargetIntensity > 0.3
      ) {
        musicTarget = musicMixForState(musicIntensity);
        musicTargetBar = bar;
        musicTargetState = gameState;
        musicTargetIntensity = musicIntensity;
      }
      const De = musicTarget,
        it = ye(1 / 0.5);
      for (let gt = 0; gt < fxTime.length; gt += 1) {
        const key = fxTime[gt];
        const Ot = (() => {
          if (key) {
            return musicBed.layers[key];
          }
          return undefined;
        })();
        if (!Ot) {
          continue;
        }
        const prev = Number.isFinite(Ot.c) ? Number(Ot.c) : 0;
        const mix = Number.isFinite(De[gt]) ? Number(De[gt]) : 0;
        const next = prev + (mix - prev) * it;
        Ot.c = next;
        if (Number.isFinite(next)) {
          Ot.g.gain.value = next;
        }
      }
    }
    const checkOcc = (occCheckTimer -= frameDt) <= 0;
    if (checkOcc) {
      occCheckTimer = 0.1;
    }
    for (const De of liveLoops) {
      if (De.lpf) {
        if (checkOcc) {
          De.occTarget = isAudioOccluded(De.px, De.py, De.pz) ? 1 : 0;
        }
        De.occ += (De.occTarget - De.occ) * ye(8);
        De.lpf.frequency.value = 2e4 * 0.085 ** fxClamp(De.occ, 0, 1);
      }
      De.audible += (De.audibleTarget - De.audible) * ye(4);
      const occScale = 1 - 0.42 * De.occ;
      De.gain += (De.gainTarget * De.audible * occScale - De.gain) * ye(De.rate);
      if (Number.isFinite(De.gain)) {
        De.g.gain.value = De.gain;
      }
      if (De.src && Math.abs(De.pitchTarget - De.pitch) > 1e-4) {
        De.pitch += (De.pitchTarget - De.pitch) * ye(8);
        if (Number.isFinite(De.pitch)) {
          De.src.playbackRate.value = De.pitch;
        }
      }
    }
  };
  const renderSelfTest = (raw?: SelfTestOpts) =>
    renderAudioSelfTest(audioCtx, readyPromise, buffers, createAudioRuntime, raw);
  return Object.assign(audioApi, {
    ctx: audioCtx,
    resume: resumeAudio,
    play: playOneShot,
    loop: playLoop,
    update: updateListener,
    ready: readyPromise,
    selfTest: renderSelfTest,
    setIntensity(te: number): void {
      intensityFloor = fxClamp(te || 0, 0, 1);
    },
    setInterior(te: number): void {
      interiorTarget = fxClamp(te || 0, 0, 1);
    },
    setVolume(te: number): void {
      volume = fxClamp(te, 0, 1);
      if (!Number.isFinite(volume)) {
        volume = 0.9;
      }
      masterVolumeGain.gain.value = volume;
    },
    setStepGain(gain: number): void {
      enemyStepGain = fxClamp(gain, 0, 1);
    },
    /** Radio mode ('signal' | 'voice' | 'off', or legacy boolean); cancels immediately when off. */
    setVoice(mode: RadioVoiceMode | boolean): void {
      radio.setVoice(mode);
    },
    /** Play a decoded pre-recorded voice clip through the full radio DSP chain (future Route 1 hook). */
    playRadioClip(buffer: AudioBuffer, mood: RadioMood = 'tactical'): void {
      radio.playRadioClip(buffer, mood);
    },
    setPaused(te: boolean): void {
      // ue gates bus silence in update; paused ⇒ muted.
      const resumed = isPaused && !te;
      isPaused = te;
      if (resumed) {
        radio.flushHeldOnResume();
      }
    },
    names: Object.keys(soundBank).filter((te): boolean => !soundBank[te]?.isIR),
    get intensity() {
      return musicIntensity;
    },
    get interior() {
      return interiorMix;
    },
    debug() {
      let te = 0;
      const he = audioCtx.currentTime;
      for (const pool of [voicePools.world, voicePools.near, voicePools.dry, voicePools.music]) {
        for (const voice of pool) {
          if (voice.end > he) {
            te += 1;
          }
        }
      }
      return {
        state: audioCtx.state,
        sampleRate: audioCtx.sampleRate,
        buffers: bufCount,
        queued: synthQueue.length,
        genMs: Math.round(synthMs),
        bootMs: Math.round(bootMs),
        voices: te,
        loops: liveLoops.size,
        tracked: enemyTracks.size,
        music: musicBed.playing,
        intensity: +musicIntensity.toFixed(2),
        interior: +interiorMix.toFixed(2),
        gameState: gameState,
        reverb: [Boolean(outdoorReverb.buffer), Boolean(indoorReverb.buffer)],
      };
    },
  });
}
export { createAudio, createAudioRuntime };
