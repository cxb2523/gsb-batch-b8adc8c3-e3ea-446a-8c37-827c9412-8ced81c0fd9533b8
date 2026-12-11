import type { Camera } from 'three';
import type { Vector3 } from '../../three/binds';
import type { QualityPreset } from '../../context';
import type { RadioMood, RadioVoiceMode } from '../radio-dsp';

export interface ArcMark {
  el: HTMLElement;
  life: number;
  src: Vector3;
  ang: number;
  rot: number;
  max?: number;
}
export interface RadioLine {
  text: string;
  secs: number;
  /** English copy for TTS when the active locale has no voice pack. */
  fallbackText?: string;
  /** Situational radio mood for DSP carrier/prosody shaping. */
  mood?: RadioMood;
}
export interface FeedLine {
  el: HTMLElement;
  life: number;
  weak: boolean;
  out?: boolean;
}
export interface MarkerIn {
  pos: Vector3;
  kind?: string;
  short?: string;
}
export interface HudMarker extends MarkerIn {
  cEl: HTMLElement;
  wEl: HTMLElement;
  cDist: HTMLElement | null;
  wDist: HTMLElement | null;
  lastD: number;
  lastC: number;
  lastW: string;
  vis: null;
}
export interface HudHost {
  events: {
    on(event: string, handler: (payload?: unknown) => void): void;
    emit(event: string, payload?: unknown): void;
  };
  time: { frame: number };
  /** systems/pickups.ts: where the pickups are and which one the player can take now. */
  pickups?: {
    items: readonly { kind: string; x: number; y: number; z: number; taken: boolean }[];
    focus: { item: { kind: string } | null; needed: boolean };
  };
  input: {
    setPrompt?: (on: boolean) => void;
    touch?: boolean;
    gamepad?: boolean;
    locked?: boolean;
    sensitivity?: number;
    invertY?: boolean;
    aimAssist?: boolean;
  };
  player: {
    ads?: number;
    yaw: number;
    pos: Vector3;
    alive: boolean;
    sprinting?: boolean;
    health: number;
    maxHealth: number;
    setFov?: (fov: number) => void;
  };
  weapon?: {
    state?: string;
    spread?: number;
    magSize?: number;
    ammo?: number;
    reserve?: number;
    name?: string;
    fireMode?: string;
    fireModes?: readonly string[];
    /** A magnified scope is aimed: draw the scope and hide the crosshair. */
    scoped?: boolean;
  };
  camera: Camera & { fov: number };
}
export interface HudSettings {
  quality: string;
  sens: number;
  invertY: boolean;
  /** Aim assist (systems/aim-assist.ts); off by default. */
  aimAssist: boolean;
  volume: number;
  /** Radio comms mode: encrypted signal, browser speech, or off. */
  voice: RadioVoiceMode;
  /** # One new # */
  mutations: boolean;
  fov: number;
}
export interface MenuActions {
  deploy?: (ev?: Event) => void;
  resume?: (ev?: Event) => void;
  restart?: (ev?: Event) => void;
  retry?: (ev?: Event) => void;
  redeploy?: (ev?: Event) => void;
  settings?: (ev?: Event) => void;
  controls?: (ev?: Event) => void;
}
export interface MenuRoot {
  input: HudHost['input'];
  audio?: {
    setVolume?: (volume: number) => void;
    setVoice?: (mode: RadioVoiceMode | boolean) => void;
  };
  player?: { setFov?: (fov: number) => void };
  params: { shot?: string; q?: string; daily?: string };
  quality: { name?: string };
  render?: { setQuality?: (quality: QualityPreset) => void };
  events: { emit(event: string, payload?: unknown): void };
}
