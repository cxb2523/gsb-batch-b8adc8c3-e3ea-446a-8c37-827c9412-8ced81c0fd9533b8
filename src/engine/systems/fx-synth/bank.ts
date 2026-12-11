/**
 * Procedural sound bank registry, normalization, synchronous/incremental rendering,
 * bus routing metadata, and silent-audio fallback handle.
 */
import {
  genContainerBang,
  genFoghorn,
  genHalyard,
  genIrOutdoor,
  genIrShed,
  genRain,
  genRainInterior,
  genSea,
  genSeagullCry,
  genThunder,
  genWind,
} from './ambience-music';
import {
  genComplete,
  genDeath,
  genMusicBed,
  genMusicCello,
  genMusicPerc,
  genMusicPulse,
  genMusicSignal,
  genObjective,
  genObjectiveAll,
  MUSIC_CONFIG,
} from './music';
import {
  createRng,
  fadeEdges,
  hashName,
  peakAbs,
  scaleBuffer,
  type Rand,
  type SoundGenerator,
} from './dsp';
import {
  genAlert,
  genExplosion,
  genLurcherDie,
  genLurcherFire,
  genLurcherServo,
  genLurcherStep,
  genRadioSquelch,
  genRelayCut,
  genRelayHum,
  genSpotterDie,
  genSpotterFire,
  genSpotterRotor,
  genTelegraph,
  genUiClick,
  genUiHover,
} from './enemies-combat';
import {
  genEarRing,
  genHurt,
  genImpactConcrete,
  genImpactEnemy,
  genImpactGlass,
  genImpactMetal,
  genImpactWater,
  genImpactWood,
  genJump,
  genLand,
  genRicochet,
  genStepConcrete,
  genStepMetal,
  genStepWater,
} from './player-impacts';
import {
  genReloadBolt,
  genReloadMagin,
  genReloadMagout,
  genRifleDry,
  genRifleShot,
  genRifleTailIn,
  genRifleTailOut,
  genShellBounce,
  genWhiz,
} from './weapons';
import {
  genAkShot,
  genBoltCycle,
  genPistolShot,
  genShotgunShot,
  genSmgShot,
  genSniperShot,
} from './weapon-shots';

export type SoundGenFn = (
  sampleRate: number,
  rand: Rand,
  variant: number,
) => Float32Array | readonly Float32Array[] | SoundGenerator;

export interface ClipSource {
  loop?: number;
  isIR?: number;
  peak: number;
}

export interface SoundSpec extends ClipSource {
  gen: SoundGenFn;
  n: number;
  sampleRate: number;
  bus?: string;
  max?: number;
  pri?: number;
  boot?: number;
  ref?: number;
  roll?: number;
  music?: number;
}

export interface RenderedClip {
  sampleRate: number;
  channels: Float32Array[];
  loop: boolean;
}

export const SAMPLE_RATE_UI = 44_100;
export const SAMPLE_RATE_WORLD = 32e3;
export const SAMPLE_RATE_DRY = 22_050;

export const fxSoundBank: Record<string, SoundSpec> = {
  rifle_shot: {
    gen: genRifleShot,
    n: 4,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.97,
    bus: 'near',
    max: 5,
    pri: 9,
    boot: 1,
  },
  smg_shot: {
    gen: genSmgShot,
    n: 4,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.9,
    bus: 'near',
    max: 6,
    pri: 9,
    boot: 1,
  },
  shotgun_shot: {
    gen: genShotgunShot,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.86,
    bus: 'near',
    max: 4,
    pri: 9,
    boot: 1,
  },
  pistol_shot: {
    gen: genPistolShot,
    n: 4,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.95,
    bus: 'near',
    max: 5,
    pri: 9,
    boot: 1,
  },
  ak_shot: {
    gen: genAkShot,
    n: 4,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.97,
    bus: 'near',
    max: 5,
    pri: 9,
    boot: 1,
  },
  sniper_shot: {
    gen: genSniperShot,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.95,
    bus: 'near',
    max: 3,
    pri: 9,
    boot: 1,
  },
  rifle_tail_out: {
    gen: genRifleTailOut,
    n: 2,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.5,
    bus: 'dry',
    max: 3,
    pri: 8,
    boot: 1,
  },
  rifle_tail_in: {
    gen: genRifleTailIn,
    n: 2,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.62,
    bus: 'dry',
    max: 3,
    pri: 8,
    boot: 1,
  },
  rifle_dry: {
    gen: genRifleDry,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.5,
    bus: 'near',
    max: 2,
    pri: 6,
    // Deferred: first empty-click hitch is rare vs Ready-path synth cost.
  },
  reload_magout: {
    gen: genReloadMagout,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.6,
    bus: 'near',
    max: 2,
    pri: 6,
  },
  reload_magin: {
    gen: genReloadMagin,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.65,
    bus: 'near',
    max: 2,
    pri: 6,
  },
  reload_bolt: {
    gen: genReloadBolt,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.8,
    bus: 'near',
    max: 2,
    pri: 6,
  },
  bolt_cycle: {
    gen: genBoltCycle,
    n: 2,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.7,
    bus: 'near',
    max: 2,
    pri: 6,
  },
  shell_bounce: {
    gen: genShellBounce,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.3,
    bus: 'world',
    max: 4,
    pri: 1,
    ref: 2,
    roll: 1,
  },
  step_concrete: {
    gen: genStepConcrete,
    n: 4,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.45,
    bus: 'near',
    max: 3,
    pri: 3,
    boot: 1,
  },
  step_water: {
    gen: genStepWater,
    n: 3,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.5,
    bus: 'near',
    max: 3,
    pri: 3,
    // Deferred: spawn apron is concrete; water/metal synthesize on first use / queue.
  },
  step_metal: {
    gen: genStepMetal,
    n: 3,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.5,
    bus: 'near',
    max: 3,
    pri: 3,
  },
  land: {
    gen: genLand,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.7,
    bus: 'near',
    max: 2,
    pri: 4,
  },
  jump: {
    gen: genJump,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.35,
    bus: 'near',
    max: 2,
    pri: 3,
  },
  hurt: {
    gen: genHurt,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.85,
    bus: 'dry',
    max: 2,
    pri: 8,
  },
  ear_ring: {
    gen: genEarRing,
    n: 1,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.2,
    bus: 'dry',
    max: 1,
    pri: 5,
  },
  impact_metal: {
    gen: genImpactMetal,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.7,
    bus: 'world',
    max: 4,
    pri: 4,
    ref: 4,
    roll: 0.7,
  },
  impact_concrete: {
    gen: genImpactConcrete,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.7,
    bus: 'world',
    max: 4,
    pri: 4,
    ref: 4,
    roll: 0.7,
  },
  impact_wood: {
    gen: genImpactWood,
    n: 2,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.7,
    bus: 'world',
    max: 3,
    pri: 4,
    ref: 4,
    roll: 0.7,
  },
  impact_water: {
    gen: genImpactWater,
    n: 2,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.6,
    bus: 'world',
    max: 3,
    pri: 4,
    ref: 4,
    roll: 0.7,
  },
  impact_enemy: {
    gen: genImpactEnemy,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.75,
    bus: 'world',
    max: 4,
    pri: 5,
    ref: 5,
    roll: 0.6,
  },
  impact_glass: {
    gen: genImpactGlass,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.6,
    bus: 'world',
    max: 2,
    pri: 4,
    ref: 4,
    roll: 0.7,
  },
  whiz: {
    gen: genWhiz,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.5,
    bus: 'world',
    max: 3,
    pri: 5,
    ref: 2.5,
    roll: 0.6,
  },
  ricochet: {
    gen: genRicochet,
    n: 3,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.4,
    bus: 'world',
    max: 2,
    pri: 3,
    ref: 5,
    roll: 0.6,
  },
  spotter_fire: {
    gen: genSpotterFire,
    n: 2,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.85,
    bus: 'world',
    max: 5,
    pri: 7,
    ref: 7,
    roll: 0.55,
  },
  lurcher_fire: {
    gen: genLurcherFire,
    n: 2,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.95,
    bus: 'world',
    max: 5,
    pri: 7,
    ref: 8,
    roll: 0.5,
  },
  lurcher_step: {
    gen: genLurcherStep,
    n: 3,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.7,
    bus: 'world',
    max: 4,
    pri: 3,
    ref: 5,
    roll: 0.8,
  },
  spotter_die: {
    gen: genSpotterDie,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.85,
    bus: 'world',
    max: 3,
    pri: 7,
    ref: 7,
    roll: 0.5,
  },
  lurcher_die: {
    gen: genLurcherDie,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.9,
    bus: 'world',
    max: 3,
    pri: 7,
    ref: 7,
    roll: 0.5,
  },
  telegraph: {
    gen: genTelegraph,
    n: 2,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.42,
    bus: 'world',
    max: 4,
    pri: 6,
    ref: 6,
    roll: 0.6,
  },
  alert: {
    gen: genAlert,
    n: 2,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.5,
    bus: 'world',
    max: 3,
    pri: 6,
    ref: 8,
    roll: 0.5,
  },
  explosion: {
    gen: genExplosion,
    n: 2,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.97,
    bus: 'world',
    max: 3,
    pri: 10,
    ref: 12,
    roll: 0.5,
  },
  relay_cut: {
    gen: genRelayCut,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.75,
    bus: 'world',
    max: 2,
    pri: 8,
    ref: 6,
    roll: 0.5,
  },
  thunder: {
    gen: genThunder,
    n: 2,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.8,
    bus: 'dry',
    max: 2,
    pri: 6,
  },
  foghorn: {
    gen: genFoghorn,
    n: 1,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.5,
    bus: 'world',
    max: 1,
    pri: 2,
  },
  seagull_cry: {
    gen: genSeagullCry,
    n: 2,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.4,
    bus: 'world',
    max: 2,
    pri: 1,
  },
  halyard: {
    gen: genHalyard,
    n: 2,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.3,
    bus: 'world',
    max: 2,
    pri: 1,
  },
  container_bang: {
    gen: genContainerBang,
    n: 1,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.6,
    bus: 'world',
    max: 1,
    pri: 2,
  },
  radio_squelch: {
    gen: genRadioSquelch,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.22,
    bus: 'dry',
    max: 2,
    pri: 9,
  },
  ui_click: {
    gen: genUiClick,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.3,
    bus: 'dry',
    max: 2,
    pri: 9,
  },
  ui_hover: {
    gen: genUiHover,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.12,
    bus: 'dry',
    max: 2,
    pri: 9,
  },
  objective: {
    gen: genObjective,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.6,
    bus: 'music',
    max: 1,
    pri: 9,
  },
  objective_all: {
    gen: genObjectiveAll,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.65,
    bus: 'music',
    max: 1,
    pri: 9,
  },
  complete: {
    gen: genComplete,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.7,
    bus: 'music',
    max: 1,
    pri: 9,
  },
  death: {
    gen: genDeath,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.75,
    bus: 'music',
    max: 1,
    pri: 9,
  },
  spotter_rotor: {
    gen: genSpotterRotor,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.6,
    loop: 1,
    ref: 5,
    roll: 0.9,
  },
  lurcher_servo: {
    gen: genLurcherServo,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.42,
    loop: 1,
    ref: 4,
    roll: 1,
  },
  relay_hum: {
    gen: genRelayHum,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.4,
    loop: 1,
    ref: 2.5,
    roll: 1.4,
  },
  rain: {
    gen: genRain,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.5,
    loop: 1,
  },
  rain_interior: {
    gen: genRainInterior,
    n: 1,
    sampleRate: SAMPLE_RATE_WORLD,
    peak: 0.7,
    loop: 1,
  },
  wind: {
    gen: genWind,
    n: 1,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.5,
    loop: 1,
  },
  sea: {
    gen: genSea,
    n: 1,
    sampleRate: SAMPLE_RATE_DRY,
    peak: 0.5,
    loop: 1,
    ref: 10,
    roll: 0.6,
  },
  music_bed: {
    gen: genMusicBed,
    n: 1,
    sampleRate: MUSIC_CONFIG.sampleRate,
    peak: 0.5,
    loop: 1,
    music: 1,
  },
  music_pulse: {
    gen: genMusicPulse,
    n: 1,
    sampleRate: MUSIC_CONFIG.sampleRate,
    peak: 0.45,
    loop: 1,
    music: 1,
  },
  music_perc: {
    gen: genMusicPerc,
    n: 1,
    sampleRate: MUSIC_CONFIG.sampleRate,
    peak: 0.7,
    loop: 1,
    music: 1,
  },
  music_cello: {
    gen: genMusicCello,
    n: 1,
    sampleRate: MUSIC_CONFIG.sampleRate,
    peak: 0.45,
    loop: 1,
    music: 1,
  },
  music_signal: {
    gen: genMusicSignal,
    n: 1,
    sampleRate: MUSIC_CONFIG.sampleRate,
    peak: 0.45,
    loop: 1,
    music: 1,
  },
  ir_outdoor: {
    gen: genIrOutdoor,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.9,
    isIR: 1,
  },
  ir_shed: {
    gen: genIrShed,
    n: 1,
    sampleRate: SAMPLE_RATE_UI,
    peak: 0.9,
    isIR: 1,
  },
};

export const fxEventAliases: Record<string, string> = {
  step: 'step_concrete',
  impact: 'impact_concrete',
  hurt: 'hurt',
  objective_done: 'objective',
  extraction: 'complete',
  enemy_alert: 'alert',
};

export const fxBusDry: Record<string, string> = {
  metal: 'impact_metal',
  concrete: 'impact_concrete',
  wood: 'impact_wood',
  water: 'impact_water',
  glass: 'impact_glass',
  dirt: 'impact_concrete',
  rubber: 'impact_wood',
};

export const fxImageCache: Record<string, string> = {
  metal: 'step_metal',
  water: 'step_water',
  concrete: 'step_concrete',
  wood: 'step_concrete',
  dirt: 'step_concrete',
  glass: 'step_concrete',
  rubber: 'step_concrete',
};

export const fxBusMusic = new Set<string>([
  'thunder',
  'foghorn',
  'objective',
  'objective_all',
  'complete',
  'death',
  'explosion',
  'rifle_tail_in',
  'spotter_die',
  'lurcher_die',
  'relay_cut',
  'container_bang',
  'ear_ring',
]);

export const fxBusWorld: readonly string[] = [
  'ir_outdoor',
  'ir_shed',
  'rain',
  'whiz',
  'reload_magout',
  'reload_magin',
  'reload_bolt',
  'bolt_cycle',
  'shell_bounce',
  'impact_concrete',
  'impact_metal',
  'land',
  'jump',
  'hurt',
  'music_bed',
  'wind',
  'music_signal',
  'impact_enemy',
  'impact_wood',
  'impact_water',
  'impact_glass',
  'ricochet',
  'spotter_rotor',
  'lurcher_servo',
  'alert',
  'telegraph',
  'spotter_fire',
  'lurcher_fire',
  'lurcher_step',
  'ui_click',
  'ui_hover',
  'radio_squelch',
  'sea',
  'rain_interior',
  'relay_hum',
  'spotter_die',
  'lurcher_die',
  'explosion',
  'ear_ring',
  'death',
  'music_pulse',
  'music_perc',
  'music_cello',
  'relay_cut',
  'objective',
  'thunder',
  'objective_all',
  'complete',
  'seagull_cry',
  'halyard',
  'foghorn',
  'container_bang',
];

export const fxTime: readonly string[] = [
  'music_bed',
  'music_pulse',
  'music_perc',
  'music_cello',
  'music_signal',
];

function isGenerator(value: unknown): value is SoundGenerator {
  return Boolean(
    value && typeof value === 'object' && typeof (value as { next?: unknown }).next === 'function',
  );
}

function asClipChannels(raw: unknown): Float32Array | Float32Array[] {
  if (raw instanceof Float32Array) {
    return raw;
  }
  if (Array.isArray(raw)) {
    const channels: Float32Array[] = [];
    for (const ch of raw) {
      if (!(ch instanceof Float32Array)) {
        throw new TypeError('clip channel');
      }
      channels.push(ch);
    }
    return channels;
  }
  throw new TypeError('clip');
}

export function fxNormalizeClip(
  spec: ClipSource,
  raw: Float32Array | readonly Float32Array[],
  sampleRate: number,
): RenderedClip {
  const channels = Array.isArray(raw) ? [...raw] : [raw];
  if (!spec.loop) {
    const fadeIn = spec.isIR ? 0 : 3e-4;
    const fadeOut = spec.isIR ? 0.05 : 0.012;
    for (const channel of channels) {
      fadeEdges(channel, sampleRate, fadeIn, fadeOut);
    }
  }
  let maxPeak = 0;
  for (const channel of channels) {
    maxPeak = Math.max(maxPeak, peakAbs(channel));
  }
  const gain = maxPeak > 0 ? spec.peak / maxPeak : 1;
  for (const channel of channels) {
    scaleBuffer(channel, gain);
  }
  return { sampleRate, channels, loop: Boolean(spec.loop) };
}

export function fxRenderSound(name: string, variant = 0, sampleRate?: number): RenderedClip | null {
  const entry = fxSoundBank[name];
  if (!entry) return null;
  const rate = sampleRate || entry.sampleRate;
  const variantIdx = variant % entry.n;
  let result: unknown = entry.gen(rate, createRng(hashName(name) + variantIdx * 7_919), variantIdx);
  if (isGenerator(result)) {
    let step = result.next();
    while (!step.done) {
      step = result.next();
    }
    result = step.value;
  }
  return fxNormalizeClip(entry, asClipChannels(result), rate);
}

export function fxRenderSoundAsync(
  name: string,
  variant = 0,
  sampleRate?: number,
): { step(): RenderedClip | null } | null {
  const entry = fxSoundBank[name];
  if (!entry) return null;
  const rate = sampleRate || entry.sampleRate;
  const variantIdx = variant % entry.n;
  let result: unknown = entry.gen(rate, createRng(hashName(name) + variantIdx * 7_919), variantIdx);
  let clip: RenderedClip | null = null;
  return {
    step(): RenderedClip | null {
      if (clip) return clip;
      if (isGenerator(result)) {
        const stepResult = result.next();
        if (!stepResult.done) return null;
        result = stepResult.value;
      }
      clip = fxNormalizeClip(entry, asClipChannels(result), rate);
      return clip;
    },
  };
}

export function createSilentAudio() {
  const noop = (): void => {};
  const silentLoop = { setPos: noop, setGain: noop, setPitch: noop, stop: noop };
  return {
    silent: true,
    update: noop,
    resume: noop,
    play: noop,
    loop: () => silentLoop,
    setIntensity: noop,
    setInterior: noop,
    setVolume: noop,
    setPaused: noop,
    debug: () => ({ state: 'none' }),
    names: Object.keys(fxSoundBank),
    ready: Promise.resolve(),
  };
}
