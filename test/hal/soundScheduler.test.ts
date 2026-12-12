/**
 * Regression tests for src/hal/audio/SoundOutput.ts's scheduling lifecycle, the behaviour the task
 * describes: clean track switches (previous generation cancelled, latest request wins), pause/resume
 * that freezes the clock and the driver instead of replaying the paused wall time, drift-free long
 * runs with a gapless timeline, background/foreground holds, and full resource release across repeated
 * sound toggles.
 *
 * The stand-in AudioContext is clock-controlled: `currentTime` only moves when the test advances it
 * while the context is running, exactly like the real audio clock, and every source records the
 * start/stop calls the scheduler makes. The lifecycle tests use a small zero driver image, so they run
 * without the proprietary game data; the last describe renders the real DRIVER1.BIN when present.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SoundOutput, type SoundOutputDocument } from '../../src/hal/audio/SoundOutput';

const DATA = process.env['MM_DATA_DIR'] ?? join(process.cwd(), 'MicroMac');
const DRIVER_FILE = join(DATA, 'DRIVER1.BIN');
const haveDriver = existsSync(DRIVER_FILE);

/** 8 KiB of zero image: every driver pointer reads as 0 and the silence list ends immediately. */
const EMPTY_IMAGE = new Uint8Array(0x2000);
const LEAD = 0.025;

class FakeAudioParam {
  value: number;
  constructor(value = 0) { this.value = value; }
  cancelScheduledValues(_t: number): void { /* recorded nowhere needed */ }
  setTargetAtTime(v: number, _t: number, _c: number): void { this.value = v; }
}

class FakeBuffer {
  readonly data: Float32Array;
  constructor(readonly length: number, readonly sampleRate: number) { this.data = new Float32Array(length); }
  getChannelData(): Float32Array { return this.data; }
}

class FakeSource {
  buffer: FakeBuffer | undefined;
  onended: (() => void) | null = null;
  startedAt: number | undefined;
  readonly stopTimes: number[] = [];
  disconnected = false;
  constructor(private readonly ctx: FakeContext) {}
  connect(): void { /* the graph is a no-op stand-in */ }
  start(when?: number): void {
    this.startedAt = when ?? this.ctx.currentTime;
    this.ctx.started.push(this);
  }
  stop(when?: number): void { this.stopTimes.push(when ?? this.ctx.currentTime); }
  disconnect(): void { this.disconnected = true; }
}

class FakeGain {
  readonly gain = new FakeAudioParam(0.7);
  disconnected = false;
  connect(): void { /* no-op */ }
  disconnect(): void { this.disconnected = true; }
}

class FakeContext {
  currentTime = 0;
  readonly sampleRate: number;
  state: 'running' | 'suspended' | 'closed' = 'running';
  readonly destination = {};
  readonly started: FakeSource[] = [];
  readonly buffers: FakeBuffer[] = [];
  readonly gains: FakeGain[] = [];
  closeCalls = 0;
  suspendCalls = 0;
  resumeCalls = 0;
  constructor(sampleRate = 48000) { this.sampleRate = sampleRate; }
  createGain(): FakeGain { const g = new FakeGain(); this.gains.push(g); return g; }
  createBuffer(_channels: number, length: number, sampleRate: number): FakeBuffer {
    const b = new FakeBuffer(length, sampleRate); this.buffers.push(b); return b;
  }
  createBufferSource(): FakeSource { return new FakeSource(this); }
  suspend(): Promise<void> { this.suspendCalls++; this.state = 'suspended'; return Promise.resolve(); }
  resume(): Promise<void> { this.resumeCalls++; this.state = 'running'; return Promise.resolve(); }
  close(): Promise<void> { this.closeCalls++; this.state = 'closed'; return Promise.resolve(); }
  /** The audio clock freezes while suspended, as the spec says. */
  advance(seconds: number): void { if (this.state === 'running') this.currentTime += seconds; }
}

/** A context whose source surface lacks suspend(): the cancel-and-hold fallback path. */
class LegacyContext {
  currentTime = 0;
  sampleRate = 48000;
  readonly destination = {};
  readonly sources: LegacySource[] = [];
  createGain(): { gain: { value: number }; connect: () => void; disconnect: () => void } {
    return { gain: { value: 0 }, connect: () => undefined, disconnect: () => undefined };
  }
  createBuffer(_ch: number, length: number): LegacyBuffer { return new LegacyBuffer(length); }
  createBufferSource(): LegacySource { const s = new LegacySource(this); this.sources.push(s); return s; }
  resume(): Promise<void> { return Promise.resolve(); }
  advance(s: number): void { this.currentTime += s; }
}
class LegacyBuffer {
  readonly data: Float32Array;
  constructor(readonly length: number) { this.data = new Float32Array(length); }
  getChannelData(): Float32Array { return this.data; }
}
class LegacySource {
  buffer: LegacyBuffer | undefined;
  startedAt: number | undefined;
  stopCount = 0;
  constructor(private readonly ctx: LegacyContext) {}
  connect(): void { /* no-op */ }
  start(at: number): void { this.startedAt = at; }
  stop(): void { this.stopCount++; }
  disconnect(): void { /* no-op */ }
}

class FakeDoc implements SoundOutputDocument {
  visibilityState: string = 'visible';
  private readonly handlers = new Set<() => void>();
  addEventListener(_type: string, fn: () => void): void { this.handlers.add(fn); }
  removeEventListener(_type: string, fn: () => void): void { this.handlers.delete(fn); }
  handlerCount(): number { return this.handlers.size; }
  hide(): void { this.visibilityState = 'hidden'; for (const h of [...this.handlers]) h(); }
  show(): void { this.visibilityState = 'visible'; for (const h of [...this.handlers]) h(); }
}

function installContext(ctx: FakeContext): void {
  vi.stubGlobal('AudioContext', function (this: unknown) { return ctx; });
}

/** Adjacent scheduled blocks must tile the audio timeline with no gap or overlap. */
function expectGapless(sources: readonly FakeSource[], sampleRate: number): void {
  for (let i = 1; i < sources.length; i++) {
    const prev = sources[i - 1]!;
    const cur = sources[i]!;
    const prevEnd = (prev.startedAt ?? 0) + (prev.buffer!.length / sampleRate);
    expect(cur.startedAt ?? 0, `block ${i} starts at ${cur.startedAt}, previous ends at ${prevEnd}`)
      .toBeCloseTo(prevEnd, 9);
  }
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('SoundOutput scheduling', () => {
  it('queues contiguous blocks a small look-ahead ahead of the playhead', () => {
    const ctx = new FakeContext();
    installContext(ctx);
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    expect(out.running).toBe(true);
    out.pump();

    expect(ctx.started).toHaveLength(4);                       // LEAD 0.025 + AHEAD 0.2, 50 ms blocks
    expectGapless(ctx.started, ctx.sampleRate);
    const queued = ctx.started.reduce((n, s) => n + s.buffer!.length, 0) / ctx.sampleRate;
    expect(queued).toBeGreaterThan(0.1);
    expect(queued).toBeLessThan(0.5);
    expect(ctx.started[0]!.startedAt).toBeCloseTo(LEAD, 9);

    const before = ctx.started.length;
    out.pump();                                               // the queue is still full
    expect(ctx.started).toHaveLength(before);

    ctx.advance(0.2);
    out.pump();                                               // the playhead moved: top up
    expect(ctx.started.length).toBeGreaterThan(before);
    expectGapless(ctx.started, ctx.sampleRate);
  });

  it('cancels the previous generation on setSong and anchors the new one at the playhead', () => {
    const ctx = new FakeContext();
    installContext(ctx);
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    out.pump();
    const oldGeneration = [...ctx.started];
    expect(oldGeneration.length).toBeGreaterThan(2);

    out.setSong(1);
    // Every block the old song had queued is stopped immediately (at the current audio clock), so the
    // old track cannot keep sounding while the new one is rendered.
    for (const s of oldGeneration) expect(s.stopTimes.length).toBe(1);

    out.pump();
    const fresh = ctx.started.slice(oldGeneration.length);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh[0]!.startedAt).toBeCloseTo(ctx.currentTime + LEAD, 9);
    // The new blocks form their own contiguous timeline.
    expectGapless(fresh, ctx.sampleRate);
  });

  it('makes a rapid 1 -> 2 -> 3 -> 2 -> 1 burst end on the latest song with no overlapping generation', () => {
    const ctx = new FakeContext();
    installContext(ctx);
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    out.pump();

    const totalBefore = ctx.started.length;
    for (const song of [1, 2, 3, 2, 1]) out.setSong(song);

    // The output layer latches the latest request unconditionally (driver offset REQUESTED_SONG 0x125A).
    expect(out.driver.data[0x125A]).toBe(1);

    // Every source queued by the initial generation was cancelled by the first switch; each later
    // switch cancels whatever the previous reset had tracked (the set is cleared on cancellation).
    for (const s of ctx.started.slice(0, totalBefore)) expect(s.stopTimes.length).toBeGreaterThan(0);

    // One pump renders exactly one generation for the final request: a bounded AHEAD window, not one
    // queue per request (which would stack songs).
    const beforePump = ctx.started.length;
    out.pump();
    const added = ctx.started.slice(beforePump);
    expect(added.length).toBeGreaterThan(0);
    expect(added.length).toBeLessThanOrEqual(5);
    expectGapless(added, ctx.sampleRate);
  });

  it('freezes the clock and driver ticks while paused and continues gaplessly on resume', () => {
    const ctx = new FakeContext();
    installContext(ctx);
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    out.pump();                                              // four blocks queued at t=0

    const tickSpy = vi.spyOn(out.driver, 'tick');
    out.pause();
    expect(out.paused).toBe(true);
    expect(ctx.suspendCalls).toBe(1);
    // The suspend path keeps the queued sources alive (the browser freezes them in place).
    expect(ctx.started.every(s => s.stopTimes.length === 0)).toBe(true);

    ctx.advance(30);                                         // the clock is frozen while suspended
    expect(ctx.currentTime).toBe(0);
    const heldCount = ctx.started.length;
    for (let i = 0; i < 20; i++) out.pump();                 // rAF keeps calling pump
    expect(ctx.started.length).toBe(heldCount);              // nothing new is scheduled
    expect(tickSpy).not.toHaveBeenCalled();                  // the driver/OPL stream is frozen too

    out.resume();
    expect(out.paused).toBe(false);
    expect(ctx.resumeCalls).toBe(1);

    // A normal frame cadence after resume: small clock steps and one pump per frame.
    for (let frame = 0; frame < 60; frame++) { ctx.advance(1 / 60); out.pump(); }
    expect(tickSpy.mock.calls.length).toBeGreaterThan(0);    // rendering and driver ticks resumed
    // The pre-pause and post-resume blocks tile into one timeline: no pause-length gap, no replay.
    expectGapless(ctx.started, ctx.sampleRate);
    // The simulation covered only about one second of audio; the driver tick count tracks the rendered
    // samples rather than the 30 s the test "waited" while paused.
    expect(tickSpy.mock.calls.length).toBeLessThan(200);
  });

  it('falls back to cancelling the queue when the context has no suspend()', () => {
    const ctx = new LegacyContext();
    vi.stubGlobal('AudioContext', function (this: unknown) { return ctx; });
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    out.pump();
    expect(ctx.sources.length).toBeGreaterThan(2);
    const queued = [...ctx.sources];

    out.pause();
    expect(out.paused).toBe(true);
    // Without suspend() the hold takes the queued generation back via source.stop().
    expect(queued.every(s => s.stopCount === 1)).toBe(true);

    const countWhileHeld = ctx.sources.length;
    for (let i = 0; i < 5; i++) out.pump();
    expect(ctx.sources.length).toBe(countWhileHeld);      // held: no new blocks

    out.resume();
    out.pump();
    expect(ctx.sources.length).toBeGreaterThan(countWhileHeld);
    const firstNew = ctx.sources[countWhileHeld]!;
    expect(firstNew.startedAt).toBeCloseTo(ctx.currentTime + LEAD, 9);
  });

  it('re-anchors an underrun queue to now without rendering the missed interval', () => {
    const ctx = new FakeContext();
    installContext(ctx);
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    out.pump();                                              // queue frontier ~0.225 at t=0
    const oldCount = ctx.started.length;

    ctx.advance(5);                                          // tab throttled / a very late frame
    const tickSpy = vi.spyOn(out.driver, 'tick');
    out.pump();

    const added = ctx.started.slice(oldCount);
    expect(added.length).toBeGreaterThan(0);
    expect(added.length).toBeLessThanOrEqual(5);             // only the AHEAD window is rendered
    expect(added[0]!.startedAt).toBeCloseTo(5 + LEAD, 9);    // new timeline starts at the playhead
    for (const s of ctx.started.slice(0, oldCount)) expect(s.stopTimes.length).toBeGreaterThan(0);
    // Four 50 ms blocks cost about 14 driver ticks, never the ~350 a 5 s catch-up render would cost.
    expect(tickSpy.mock.calls.length).toBeLessThan(60);
  });

  it('keeps a gapless bounded timeline and a tick rate that does not accumulate over a long run', () => {
    const ctx = new FakeContext(48000);
    installContext(ctx);
    const out = new SoundOutput(EMPTY_IMAGE);
    const tickSpy = vi.spyOn(out.driver, 'tick');
    out.start();

    const seconds = 30;                                      // 30 s at 60 fps
    const frames = seconds * 60;
    for (let f = 0; f < frames; f++) { ctx.advance(1 / 60); out.pump(); }

    expectGapless(ctx.started, ctx.sampleRate);
    const totalBufferSeconds = ctx.started.reduce((n, s) => n + s.buffer!.length, 0) / ctx.sampleRate;
    expect(totalBufferSeconds).toBeGreaterThan(seconds - 0.1);
    expect(totalBufferSeconds).toBeLessThan(seconds + 0.5);  // the AHEAD pre-roll is the only extra

    // The driver is ticked from rendered OPL samples at 70.086 Hz per audio second; over 30 s that is
    // ~2103 ticks. A schedule-driven lag would make this count drift with wall-clock frame count.
    const expectedTicks = totalBufferSeconds * 70.086;
    expect(Math.abs(tickSpy.mock.calls.length - expectedTicks)).toBeLessThan(40);

    // The future queue is bounded to roughly the AHEAD window, never growing with runtime.
    const future = ctx.started.filter(s => (s.startedAt ?? 0) >= ctx.currentTime - 0.001);
    expect(future.length).toBeLessThanOrEqual(6);
  });

  it('holds on page hide and releases on show without a burst, and detaches its listener on stop', () => {
    const ctx = new FakeContext();
    installContext(ctx);
    const doc = new FakeDoc();
    const out = new SoundOutput(EMPTY_IMAGE, { doc });
    out.start();
    out.pump();
    expect(doc.handlerCount()).toBe(1);

    doc.hide();
    expect(ctx.suspendCalls).toBe(1);
    const heldCount = ctx.started.length;
    for (let i = 0; i < 5; i++) out.pump();
    expect(ctx.started.length).toBe(heldCount);

    doc.show();
    expect(ctx.resumeCalls).toBe(1);

    out.stop();
    expect(ctx.closeCalls).toBe(1);
    expect(doc.handlerCount()).toBe(0);
    expect(out.running).toBe(false);
  });

  it('releases every resource on stop and rebuilds a fresh graph on start across repeated toggles', () => {
    const contexts: FakeContext[] = [];
    vi.stubGlobal('AudioContext', function (this: unknown) {
      const c = new FakeContext();
      contexts.push(c);
      return c;
    });
    const out = new SoundOutput(EMPTY_IMAGE);
    out.setSong(1);                                          // intent remembered before the first graph exists
    out.start();
    out.pump();
    const first = contexts[0]!;
    expect(first.started.length).toBeGreaterThan(2);

    out.stop();                                              // F3 -> NONE
    expect(first.closeCalls).toBe(1);
    expect(first.gains[0]!.disconnected).toBe(true);
    expect(first.started.every(s => s.stopTimes.length >= 1)).toBe(true);
    expect(out.running).toBe(false);

    out.start();                                             // F3 -> BLASTER
    out.pump();
    const second = contexts[1]!;
    expect(second).not.toBe(first);
    expect(out.running).toBe(true);
    expect(second.started.length).toBeGreaterThan(2);

    for (let cycle = 0; cycle < 4; cycle++) {
      out.stop();
      out.start();
      out.pump();
    }
    expect(contexts).toHaveLength(6);                        // initial + one re-enable + four cycles
    for (const c of contexts.slice(0, -1)) expect(c.closeCalls).toBe(1);
    const newest = contexts[contexts.length - 1]!;
    expect(newest.closeCalls).toBe(0);
    expect(newest.started.length).toBeGreaterThan(2);        // re-enabled output actually schedules
  });

  it('works with the repository-style minimal context that has no suspend or stop methods', () => {
    // Mirrors the FakeContext in test/hal/soundOutput.test.ts: start()/connect()/start(at) only.
    class MinimalSource {
      buffer: { data: Float32Array } | undefined;
      connect(): void { /* no-op */ }
      start(): void { /* recorded by the context below */ }
    }
    class MinimalBuffer {
      readonly data: Float32Array;
      constructor(readonly length: number) { this.data = new Float32Array(length); }
      getChannelData(): Float32Array { return this.data; }
    }
    class MinimalContext {
      currentTime = 0;
      sampleRate = 48000;
      readonly scheduled: number[] = [];
      readonly destination = {};
      createGain(): unknown { return { gain: { value: 0 }, connect: () => undefined }; }
      createBuffer(_c: number, length: number): MinimalBuffer { return new MinimalBuffer(length); }
      createBufferSource(): MinimalSource {
        const s = new MinimalSource();
        const ctx = this;
        (s as { start: (at?: number) => void }).start = (at?: number) => { ctx.scheduled.push(at ?? 0); };
        return s;
      }
      resume(): Promise<void> { return Promise.resolve(); }
    }
    const ctx = new MinimalContext();
    vi.stubGlobal('AudioContext', function (this: unknown) { return ctx; });
    const out = new SoundOutput(EMPTY_IMAGE);
    out.start();
    expect(() => out.pump()).not.toThrow();
    expect(ctx.scheduled.length).toBeGreaterThan(2);
    expect(() => out.setSong(2)).not.toThrow();
    expect(() => out.pause()).not.toThrow();
    expect(() => out.resume()).not.toThrow();
    expect(() => out.stop()).not.toThrow();
  });
});

describe.skipIf(!haveDriver)('SoundOutput with the real DRIVER1.BIN', () => {
  it('plays the requested song and cancels the prior queue on a switch', () => {
    const ctx = new FakeContext(48000);
    installContext(ctx);
    const image = readFileSync(DRIVER_FILE);
    const out = new SoundOutput(new Uint8Array(image));
    out.start();
    out.setSong(1);
    out.pump();

    let peakSong1 = 0;
    for (const s of ctx.started) for (const v of s.buffer!.data) peakSong1 = Math.max(peakSong1, Math.abs(v));
    expect(peakSong1).toBeGreaterThan(0.02);                 // the title song is really rendered

    const oldGeneration = [...ctx.started];
    out.setSong(2);
    for (let i = 0; i < 12; i++) { ctx.advance(0.05); out.pump(); }
    expect(out.driver.songPlaying(2)).toBe(true);            // the latest request reached the sequencer
    for (const s of oldGeneration) expect(s.stopTimes.length).toBeGreaterThan(0);

    let peakSong2 = 0;
    const afterSwitch = ctx.started.slice(oldGeneration.length);
    for (const s of afterSwitch) for (const v of s.buffer!.data) peakSong2 = Math.max(peakSong2, Math.abs(v));
    expect(peakSong2).toBeGreaterThan(0.02);                 // the new track is audible, not silence
  });
});
