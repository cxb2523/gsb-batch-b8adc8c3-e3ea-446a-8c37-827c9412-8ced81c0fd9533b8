/**
 * Web Audio output for the sound driver: renders the OPL2 at its own 49716 Hz, resamples to whatever the
 * browser's audio clock runs at, and schedules short buffers a little ahead of the playhead. The driver's
 * tick (the game's int 8) is counted in audio samples, so the music keeps time even when a frame is late.
 *
 * Reliability model (the requirements this file exists to meet):
 *
 * - Every scheduled `BufferSource` belongs to a *generation*. A song request, a driver stop or a hard
 *   re-anchor cancels the previous generation before the new one is scheduled, so an old track's voices can
 *   never stay audible on top of the new track, and rapid switches can never leave two songs queued. The
 *   latest request is always the one rendered: `setSong` latches it unconditionally through
 *   `SoundDriver.requestSong`, so a fast 1 -> 2 -> 1 burst ends on song 1 instead of being coalesced away.
 * - `pause()`/`resume()` hold the stream. Where the context supports `suspend()` (every real browser), the
 *   context clock and every queued source freeze at their exact positions and resume gaplessly — no samples
 *   are rendered and no driver ticks run while held, and the wall time spent paused is never rendered back.
 *   Stand-in contexts without `suspend()` fall back to cancelling the generation and freezing the render
 *   position; `resume()` starts a fresh generation from the current playhead.
 * - A queue that has fallen behind the playhead (a backgrounded tab, a long frame) is re-anchored to "now"
 *   instead of rendering the missing interval: the driver is not ticked for time nobody heard, which is
 *   what prevents fast-forward, bursts of noise and duplicated blocks on return.
 * - `stop()` releases every Web Audio resource — tracked sources, the gain node and the AudioContext
 *   itself — and detaches the visibility listener. A later `start()` builds a fresh graph and re-requests
 *   the song the output last wanted, so toggling sound off and on repeatedly neither leaks nodes nor goes
 *   silent.
 * - The page visibility listener applies the same hold while the tab is hidden and releases it on return,
 *   without overriding an explicit game pause.
 *
 * The synthesis itself (OPL2 + driver register stream + linear resampling) is untouched, so the timbre is
 * exactly what the proven driver/OPL tests render.
 */
import { SoundDriver } from '../../engine/sound/driver';
import type { SoundPort } from '../../engine/sound/port';
import { OPL2, OPL_RATE } from '../../engine/sound/opl2';

const TICK_RATE = 70.086;                // the game's timer, and the driver's
const CHUNK = 0.05;                      // seconds per scheduled buffer
const AHEAD = 0.2;                       // how far ahead of the playhead to keep the queue
const LEAD = 0.025;                      // where the first block of a fresh generation starts
const BOUNDARY_FADE = 0.006;             // per-block fade-in at a generation boundary: no click

/** The slice of the DOM document this output needs; tests inject a stand-in. */
export interface SoundOutputDocument {
  readonly visibilityState?: string;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface SoundOutputOptions {
  /** Document to attach the visibility listener to. Defaults to the global `document` when present. */
  readonly doc?: SoundOutputDocument;
}

/** AudioParam is a browser object; the test stand-in only has a numeric `value`. */
function rampGain(param: unknown, to: number, now: number, tau: number): void {
  const p = param as {
    value: number;
    cancelScheduledValues?: (t: number) => void;
    setTargetAtTime?: (value: number, startTime: number, timeConstant: number) => void;
  } | undefined;
  if (!p) return;
  try {
    if (typeof p.setTargetAtTime === 'function') {
      p.cancelScheduledValues?.(now);
      p.setTargetAtTime(to, now, tau);
    } else {
      p.cancelScheduledValues?.(now);
      p.value = to;
    }
  } catch {
    try { p.value = to; } catch { /* the parameter is a plain stand-in that refused the write */ }
  }
}

export class SoundOutput implements SoundPort {
  readonly opl = new OPL2();
  readonly driver: SoundDriver;
  private ctx: AudioContext | undefined;
  private gain: GainNode | undefined;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private next = 0;                      // when the next buffer should start on the audio clock
  private position = 0;                  // fractional position between two OPL samples
  private previous = 0; private current = 0;
  private tickCarry = 0;
  private fadeLeft = 0; private fadeLen = 1;

  /** Scheduling is allowed only while the output is not held and a graph exists. */
  private playing = false;
  /** Explicit hold from the game's pause screen. */
  private gameHeld = false;
  /** Hold from the page being hidden. Independent so returning to a visible tab never lifts a game pause. */
  private backgroundHeld = false;
  /** Whether a hold is currently freezing the graph, and which mechanism did it. */
  private holdActive = false;
  private holdMode: 'suspend' | 'cancel' | null = null;

  /** The latest song the user asked for, re-issued when a fresh context is opened after `stop()`. */
  private wantedSong?: number;

  private readonly doc: SoundOutputDocument | undefined;
  private readonly onVisibility = (): void => {
    if (!this.doc) return;
    if (this.doc.visibilityState === 'hidden') {
      this.backgroundHeld = true;
      this.applyHold();
    } else {
      this.backgroundHeld = false;
      if (!this.gameHeld) this.releaseHold();
    }
  };

  constructor(image: Uint8Array, options: SoundOutputOptions = {}) {
    this.driver = new SoundDriver(image, this.opl);
    this.driver.init();
    this.doc = options.doc ?? (typeof document !== 'undefined' ? document as unknown as SoundOutputDocument : undefined);
  }

  /** Browsers only allow audio from a click or a key press. Safe to call from every gesture. */
  start(): void {
    if (!this.ctx) {
      const Ctor = (globalThis as { AudioContext?: new () => AudioContext }).AudioContext;
      if (!Ctor) return;                       // no Web Audio in this environment: stay silent, never throw
      const ctx = new Ctor();
      this.ctx = ctx;
      const gain = ctx.createGain();
      gain.gain.value = 0.7;
      gain.connect(ctx.destination);
      this.gain = gain;
      this.gameHeld = false;
      this.backgroundHeld = false;
      this.holdActive = false;
      this.holdMode = null;
      this.next = 0;
      this.position = 0;
      this.previous = 0; this.current = 0;
      this.tickCarry = 0;
      this.attachVisibility();
      this.startGeneration(false);
      // Created from a gesture this is already running; created from a rAF (F3 re-enable) it stays
      // suspended until the next key/click's start() resumes it, which the page's gesture wiring does.
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      // A toggle-off tore the graph down while the driver kept its request; bring the current track
      // back from its first beat on the new context.
      if (this.wantedSong !== undefined) this.driver.requestSong(this.wantedSong);
      return;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    if (!this.effectivelyHeld && !this.playing) this.startGeneration(false);
  }

  get running(): boolean { return this.ctx !== undefined; }

  /** True while the game has asked for the output to be held (the Paused! screen). */
  get paused(): boolean { return this.gameHeld; }

  private get effectivelyHeld(): boolean { return this.gameHeld || this.backgroundHeld; }

  /**
   * Hold the output for a game pause. With `suspend()` the queued blocks and the audio clock freeze at
   * their exact position; otherwise the queued generation is taken back and rendering freezes. The
   * driver, the OPL chip and the resampler state are not advanced while held.
   */
  pause(): void {
    if (!this.ctx || this.gameHeld) return;
    this.gameHeld = true;
    this.applyHold();
  }

  /** Carry on from exactly where `pause` left off. Safe to call every frame while the game runs. */
  resume(): void {
    if (!this.ctx) { this.start(); return; }
    if (!this.gameHeld) return;
    this.gameHeld = false;
    if (!this.backgroundHeld) this.releaseHold();
  }

  /**
   * Release the whole output graph (sound toggled to NONE, or the page going away). The driver and its
   * song intent are kept; `start()` opens a new context and plays the wanted song again.
   */
  stop(): void {
    const ctx = this.ctx;
    const gain = this.gain;
    this.playing = false;
    this.gameHeld = false;
    this.backgroundHeld = false;
    this.holdActive = false;
    this.holdMode = null;
    this.detachVisibility();
    if (ctx) this.cancelSources(ctx.currentTime);
    try { gain?.disconnect(); } catch { /* already disconnected or a stand-in without the method */ }
    this.ctx = undefined;
    this.gain = undefined;
    this.next = 0;
    this.position = 0;
    this.previous = 0; this.current = 0;
    this.tickCarry = 0;
    const close = (ctx as unknown as { close?: () => Promise<void> } | undefined)?.close;
    if (ctx && typeof close === 'function') {
      try { void close.call(ctx).catch(() => undefined); } catch { /* closing is best effort */ }
    }
  }

  /** Call once per animation frame: tops the queue up. */
  pump(): void {
    const ctx = this.ctx;
    const gain = this.gain;
    if (!ctx || !gain || !this.playing || this.effectivelyHeld) return;
    if (ctx.state === 'suspended') {              // a resume() is still settling
      void ctx.resume().catch(() => undefined);
      return;
    }
    const now = ctx.currentTime;
    // The playhead has run past the queue (throttled/background tab, a very late frame). Restart the
    // timeline at now and do not render the gap: the music must not fast-forward and the driver must
    // not be ticked for time nobody heard.
    if (this.next < now) this.startGeneration(true);
    const frames = Math.max(1, Math.round(CHUNK * ctx.sampleRate));
    const step = OPL_RATE / ctx.sampleRate;
    while (this.next < now + AHEAD) {
      const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
      const out = buffer.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        while (this.position >= 1) { this.previous = this.current; this.current = this.sample(); this.position -= 1; }
        let v = this.previous + (this.current - this.previous) * this.position;
        if (this.fadeLeft > 0) { v *= 1 - this.fadeLeft / this.fadeLen; this.fadeLeft--; }
        out[i] = v;
        this.position += step;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.start(this.next);
      this.sources.add(source);
      source.onended = () => {
        this.sources.delete(source);
        try { source.disconnect(); } catch { /* already gone */ }
      };
      this.next += frames / ctx.sampleRate;
    }
  }

  /** One OPL sample, running the driver's tick on the way past. */
  private sample(): number {
    if (this.tickCarry <= 0) { this.driver.tick(); this.tickCarry += OPL_RATE / TICK_RATE; }
    this.tickCarry--;
    return this.opl.sample();
  }

  /**
   * Cancel every queued source and start a fresh scheduling generation anchored at the current
   * playhead. The resampler's fractional phase is intentionally kept (it is a continuous converter);
   * `tickCarry` is zeroed so the driver processes the pending request on the very first OPL sample of
   * the new block, i.e. the new song starts at its first sequence byte at the boundary.
   */
  private startGeneration(dip: boolean): void {
    const ctx = this.ctx;
    const gain = this.gain;
    if (!ctx || !gain) return;
    const now = ctx.currentTime;
    const hadSources = this.sources.size > 0;
    this.cancelSources(now);
    this.next = now + LEAD;
    this.fadeLen = Math.max(1, Math.round(BOUNDARY_FADE * ctx.sampleRate));
    this.fadeLeft = this.fadeLen;
    this.tickCarry = 0;
    this.playing = true;
    if (dip && hadSources) this.dipThroughBoundary(now);
    else rampGain(gain.gain, 0.7, now, 0.01);
  }

  /** A short master-gain dip across a switch/stop boundary keeps the cancelled tail click-free. */
  private dipThroughBoundary(now: number): void {
    const gain = this.gain;
    if (!gain) return;
    const param = gain.gain as unknown as {
      value: number;
      cancelScheduledValues?: (t: number) => void;
      setTargetAtTime?: (value: number, startTime: number, timeConstant: number) => void;
    };
    try {
      if (typeof param.setTargetAtTime === 'function') {
        param.cancelScheduledValues?.(now);
        param.setTargetAtTime(0.0001, now, 0.004);
        param.setTargetAtTime(0.7, now + LEAD + BOUNDARY_FADE, 0.006);
      } else {
        param.value = 0.7;
      }
    } catch { /* a stand-in param: the per-block fade is the click guard there */ }
  }

  private applyHold(): void {
    const ctx = this.ctx;
    if (!ctx || this.holdActive) return;
    this.playing = false;
    const suspend = (ctx as unknown as { suspend?: () => Promise<void> }).suspend;
    if (typeof suspend === 'function') {
      this.holdMode = 'suspend';
      try {
        void suspend.call(ctx).catch(() => undefined);
      } catch {
        this.holdMode = 'cancel';
        this.cancelSources(ctx.currentTime);
      }
    } else {
      this.holdMode = 'cancel';
      this.cancelSources(ctx.currentTime);
    }
    this.holdActive = true;
  }

  private releaseHold(): void {
    const ctx = this.ctx;
    if (!ctx || !this.holdActive) { this.playing = true; return; }
    this.holdActive = false;
    if (this.holdMode === 'suspend') {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      this.playing = true;               // pump's suspended-state guard waits for the resume to land
      rampGain(this.gain?.gain, 0.7, ctx.currentTime, 0.01);
    } else {
      this.holdMode = null;
      this.startGeneration(false);     // the queued generation was taken back: re-anchor with a fade
      return;
    }
    this.holdMode = null;
  }

  /** Stop and forget every tracked source. Feature-detects the stand-in source surface in tests. */
  private cancelSources(when: number): void {
    const now = this.ctx ? this.ctx.currentTime : when;
    for (const source of this.sources) {
      source.onended = null;
      const s = source as unknown as { stop?: (t?: number) => void; disconnect?: () => void };
      try {
        if (typeof s.stop === 'function') s.stop.call(source, now);
        else if (typeof s.disconnect === 'function') s.disconnect.call(source);
      } catch { /* already stopped or a stand-in that rejects */ }
      try { source.disconnect(); } catch { /* no disconnect on the stand-in */ }
    }
    this.sources.clear();
  }

  private attachVisibility(): void {
    this.doc?.addEventListener('visibilitychange', this.onVisibility);
  }

  private detachVisibility(): void {
    this.doc?.removeEventListener('visibilitychange', this.onVisibility);
  }

  // what the game's code calls, as the far calls to the driver did (SoundPort)
  setSong(n: number): void {
    this.wantedSong = n;
    // Unconditional latch: the latest request wins even under a rapid burst, and the output generation
    // is replaced right now so the old track's queued blocks are cancelled before they can be heard.
    this.driver.requestSong(n);
    if (this.ctx) this.startGeneration(true);
  }
  songPlaying(n: number): boolean { return this.driver.songPlaying(n); }
  play(n: number, music = false): void { this.driver.play(n, music); }
  isPlaying(n: number): boolean { return this.driver.isPlaying(n); }
  stopAll(): void {
    this.driver.stopAll();
    if (this.ctx) this.startGeneration(true);
  }
  stopVoices(): void {
    this.driver.stopVoices();
    if (this.ctx) this.startGeneration(true);
  }
  engine(car: number, pitch: number, running: boolean): void { this.driver.engine(car, pitch, running); }
}
