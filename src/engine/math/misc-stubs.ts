import { Color } from './vector';
import { Object3D } from './scene-graph';

export class Timer {
  getDelta(): number {
    return 0.016;
  }
  getElapsed(): number {
    return 0;
  }
  update(_time?: number): void {}
  setTimescale(_s: number): this {
    return this;
  }
  reset(): this {
    return this;
  }
  dispose(): void {}
}

export class AudioContext {
  static getContext(): any {
    return null;
  }
  static setContext(_context: unknown): void {}
}

export class AudioListener extends Object3D {
  readonly isAudioListener = true;
  context: any = null;
  gain: any = null;
  filter: any = null;
  timeDelta = 0;
  getInput(): any {
    return null;
  }
  removeFilter(): this {
    return this;
  }
  getFilter(): any {
    return this.filter;
  }
  setFilter(value: unknown): this {
    this.filter = value;
    return this;
  }
  getMasterVolume(): number {
    return 1;
  }
  setMasterVolume(_v: number): this {
    return this;
  }
}

export class Audio extends Object3D {
  listener: AudioListener;
  constructor(listener: AudioListener) {
    super();
    this.listener = listener;
  }
  setBuffer(_buffer: unknown): this {
    return this;
  }
  play(_delay?: number): this {
    return this;
  }
  pause(): this {
    return this;
  }
  stop(): this {
    return this;
  }
  setVolume(_v: number): this {
    return this;
  }
  getVolume(): number {
    return 1;
  }
  setLoop(_v: boolean): this {
    return this;
  }
  getLoop(): boolean {
    return false;
  }
}

export class InterpolateSmooth {}
export class NormalAnimationBlendMode {}
export class AttachedBindMode {}
export class DetachedBindMode {}

export class Fog {
  readonly isFog = true;
  name = '';
  color: Color;
  near: number;
  far: number;
  constructor(color: number | Color, near = 1, far = 1000) {
    this.color = color instanceof Color ? color : new Color(color);
    this.near = near;
    this.far = far;
  }
  clone(): Fog {
    return new Fog(this.color.clone(), this.near, this.far);
  }
}
