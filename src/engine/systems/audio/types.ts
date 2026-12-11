import type { EngineModule } from '../../context';
import {
  fxBusDry,
  fxBusMusic,
  fxEventAliases,
  fxImageCache,
  fxRenderSound,
  fxRenderSoundAsync,
  fxSoundBank,
} from '../fx-synth';

export interface SoundDef {
  n: number;
  isIR?: number;
  loop?: number;
  bus?: string;
  max?: number;
  pri?: number;
  ref?: number;
  roll?: number;
  music?: number;
  boot?: number;
}

export const soundBank: Record<string, SoundDef> = fxSoundBank;
export const eventAliases: Record<string, string> = fxEventAliases;
export const impactBySurface: Record<string, string> = fxBusDry;
export const stepBySurface: Record<string, string> = fxImageCache;
export const musicBus: ReadonlySet<string> = fxBusMusic;

export type RuntimeAudio = BaseAudioContext & {
  resume: () => Promise<void>;
  suspend: (when?: number) => Promise<void>;
};

export interface AudioShared {
  bufs: Map<string, AudioBuffer>;
}

export interface ShotOpts {
  surface?: string;
  variant?: number | null;
  delay?: number;
  pos?: { x?: number; y?: number; z?: number } | number[] | null;
  gain?: number;
  pitch?: number;
  jitter?: number;
  ref?: number;
  roll?: number | null;
  offset?: number;
  hrtf?: boolean;
  fade?: number;
  bus?: string;
  _auto?: boolean;
}

export interface AudioPos {
  x: number;
  y: number;
  z: number;
}

export type VoiceBus = 'world' | 'near' | 'dry' | 'music';
export type GainBus = 'world' | 'near' | 'amb' | 'dry' | 'music';

export interface Voice {
  g: GainNode;
  lpf: BiquadFilterNode | null;
  pan: PannerNode | null;
  src: AudioBufferSourceNode | null;
  end: number;
  start: number;
  name: string;
  pri: number;
}

export interface AudioBox {
  min: AudioPos;
  max: AudioPos;
}

export type RenderedClip = NonNullable<ReturnType<typeof fxRenderSound>>;
export type SynthStep = NonNullable<ReturnType<typeof fxRenderSoundAsync>>;
export type ReadyFn = (buf: AudioBuffer) => void;

export interface SynthJob {
  name: string;
  v: number;
  k: string;
  steps: SynthStep | null;
}

export type LoopPosIn = { x?: number; y?: number; z?: number } | number[];

export interface LoopControl {
  alive: boolean;
  setPos: (pos: LoopPosIn) => void;
  setGain: (gain: number) => void;
  setPitch: (pitch: number) => void;
  stop: (fade?: number) => void;
}

export interface LoopVoice {
  name: string;
  alive: boolean;
  audibleTarget: number;
  audible: number;
  occ: number;
  occTarget: number;
  px: number;
  py: number;
  pz: number;
  gainTarget: number;
  gain: number;
  pitchTarget: number;
  pitch: number;
  src: AudioBufferSourceNode | null;
  g: GainNode;
  lpf: BiquadFilterNode | null;
  pan: PannerNode | null;
  rate: number;
  d?: number;
  setPos: (pos: LoopPosIn) => void;
  setGain: (gain: number) => void;
  setPitch: (pitch: number) => void;
  stop: (fade?: number) => void;
}

export interface MusicLayer {
  g: GainNode;
  rand: AudioBufferSourceNode;
  bufCount: number;
  c?: number;
}

export interface MusicBed {
  playing: boolean;
  layers: Record<string, MusicLayer | undefined>;
  startTime?: number;
}

export interface AudioEnemy {
  alive?: boolean;
  type?: string;
  pos?: AudioPos;
}

export interface TrackState {
  loadBuffer: null;
  type: string;
  lx: number;
  ly: number;
  lz: number;
  d: number;
  tune: number;
  speed: number;
  h?: LoopControl | null;
}

export interface RelayHum {
  id: unknown;
  index: number;
  pos: AudioPos;
  h: LoopControl;
}

export interface AudioEvent {
  suppressed?: unknown;
  phase?: unknown;
  kind?: unknown;
  text?: unknown;
  fallbackText?: unknown;
  mood?: unknown;
  surface?: unknown;
  pos?: unknown;
  point?: unknown;
  enemy?: unknown;
  weaponId?: unknown;
  shotPitch?: unknown;
  shotGain?: unknown;
  reloadPitch?: unknown;
  part?: unknown;
  from?: unknown;
  dir?: unknown;
  sprint?: unknown;
  speed?: unknown;
  amount?: unknown;
  type?: unknown;
  time?: unknown;
  melee?: unknown;
  crash?: unknown;
  size?: unknown;
  id?: unknown;
  index?: unknown;
  intensity?: unknown;
  state?: unknown;
}

export interface SelfTestOpts {
  seconds?: number;
  interior?: boolean;
}

export const asEnemy = function asEnemy(value: unknown): AudioEnemy | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value;
};

export const asAudioEvent = function asAudioEvent(value: unknown): AudioEvent {
  if (!value || typeof value !== 'object') {
    return {};
  }
  return value;
};

export const asRecord = function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value as Record<string, unknown>;
};

export const readBoxes = function readBoxes(value: unknown): AudioBox[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const boxes: AudioBox[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const box = item as Record<string, unknown>;
    const min = readPos(box['min']);
    const max = readPos(box['max']);
    if (min && max) {
      boxes.push({ min, max });
    }
  }
  return boxes;
};

export function readPos(value: unknown): AudioPos | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const pos = value as Record<string, unknown>;
  const posX = pos['x'];
  const posY = pos['y'];
  const posZ = pos['z'];
  if (typeof posX !== 'number' || typeof posY !== 'number' || typeof posZ !== 'number') {
    return null;
  }
  return { x: posX, y: posY, z: posZ };
}

export const ctxString = function ctxString(
  mod: EngineModule | undefined,
  key: string,
  fallback: string,
): string {
  const value = mod?.[key];
  return typeof value === 'string' ? value : fallback;
};

export const DEFAULT_SHOT = { sound: 'rifle_shot', tail: 1 } as const;
export const WEAPON_SHOTS: Readonly<Record<string, { sound: string; tail: number }>> = {
  tr4: { sound: 'ak_shot', tail: 1.1 },
  vx9: { sound: 'smg_shot', tail: 0.6 },
  m87: { sound: 'shotgun_shot', tail: 1.35 },
  p12: { sound: 'pistol_shot', tail: 0.8 },
  awm: { sound: 'sniper_shot', tail: 1.7 },
};
