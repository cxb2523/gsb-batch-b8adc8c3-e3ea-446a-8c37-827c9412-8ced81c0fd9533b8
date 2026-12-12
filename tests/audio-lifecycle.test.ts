import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { GameAudio } from '../src/audio';

/**
 * Cross-path audio lifecycle regressions for the pause / tab-hidden / master
 * mute / music-toggle unification (acceptance A1-A6).
 *
 * The lower-level suites cover cue synthesis and the RallyMusic transport in
 * isolation; this file drives the real GameAudio state machine through the
 * exact combined transitions a player performs, with a deterministic
 * MockAudio graph and a mocked 32 ms scheduler clock.
 */

class MockParam {
  value = 0;
  readonly events: { method: string; value: number; time: number }[] = [];
  setValueAtTime(value: number, time: number): void { this.record('set', value, time); }
  setTargetAtTime(value: number, time: number, constant: number): void {
    assert.ok(Number.isFinite(constant) && constant > 0);
    this.record('target', value, time);
  }
  exponentialRampToValueAtTime(value: number, time: number): void {
    assert.ok(value > 0, 'exponential envelopes always remain positive');
    this.record('exponential', value, time);
  }
  cancelAndHoldAtTime(time: number): void { this.record('hold', this.value, time); }
  cancelScheduledValues(time: number): void { this.record('cancel', this.value, time); }
  private record(method: string, value: number, time: number): void {
    assert.ok(Number.isFinite(value));
    assert.ok(Number.isFinite(time) && time >= 0);
    this.value = value;
    this.events.push({ method, value, time });
  }
  lastTarget(): number | undefined {
    for (let i = this.events.length - 1; i >= 0; i--) {
      if (this.events[i].method === 'target') return this.events[i].value;
    }
    return undefined;
  }
}

class MockNode {
  readonly gain = new MockParam();
  readonly frequency = new MockParam();
  readonly detune = new MockParam();
  readonly Q = new MockParam();
  readonly pan = new MockParam();
  readonly delayTime = new MockParam();
  readonly threshold = new MockParam();
  readonly knee = new MockParam();
  readonly ratio = new MockParam();
  readonly attack = new MockParam();
  readonly release = new MockParam();
  readonly connections = new Set<unknown>();
  type = '';
  buffer: unknown = null;
  loop = false;
  disconnected = false;
  constructor(readonly context: MockContext, readonly kind: string) { context.nodes.push(this); }
  connect(destination: unknown): unknown { this.connections.add(destination); return destination; }
  disconnect(): void { this.disconnected = true; this.connections.clear(); }
}

class MockSource extends MockNode {
  onended: (() => void) | null = null;
  startTime = Infinity;
  stopTime = Infinity;
  ended = false;
  start(time = this.context.currentTime): void {
    assert.ok(Number.isFinite(time) && time >= this.context.currentTime, 'no stale scheduling');
    this.startTime = time;
    this.context.sources.add(this);
    this.context.started.push(this);
  }
  stop(time = this.context.currentTime): void {
    assert.ok(Number.isFinite(time) && time >= 0);
    if (!this.ended) this.stopTime = time;
  }
  flush(): void {
    if (this.ended || this.stopTime > this.context.currentTime) return;
    this.ended = true;
    this.context.sources.delete(this);
    this.onended?.();
  }
}

class MockContext {
  currentTime = 0;
  sampleRate = 12000;
  state: AudioContextState = 'running';
  readonly nodes: MockNode[] = [];
  readonly destination = new MockNode(this, 'destination');
  readonly sources = new Set<MockSource>();
  readonly started: MockSource[] = [];
  readonly listeners = new Set<() => void>();
  closeCount = 0;
  constructor() { contexts.push(this); }
  createGain(): MockNode { return new MockNode(this, 'gain'); }
  createDynamicsCompressor(): MockNode { return new MockNode(this, 'compressor'); }
  createDelay(): MockNode { return new MockNode(this, 'delay'); }
  createBiquadFilter(): MockNode { return new MockNode(this, 'filter'); }
  createStereoPanner(): MockNode { return new MockNode(this, 'pan'); }
  createConvolver(): MockNode { return new MockNode(this, 'convolver'); }
  createOscillator(): MockSource { return new MockSource(this, 'oscillator'); }
  createBufferSource(): MockSource { return new MockSource(this, 'buffer'); }
  createBuffer(channels: number, length: number): { getChannelData(channel: number): Float32Array } {
    assert.ok(Number.isInteger(length) && length > 0);
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (channel: number) => data[channel] };
  }
  addEventListener(type: string, callback: () => void): void { assert.equal(type, 'statechange'); this.listeners.add(callback); }
  removeEventListener(type: string, callback: () => void): void { assert.equal(type, 'statechange'); this.listeners.delete(callback); }
  setState(state: AudioContextState): void {
    this.state = state;
    for (const callback of [...this.listeners]) callback();
  }
  async resume(): Promise<void> { this.setState('running'); }
  async close(): Promise<void> { this.closeCount++; this.setState('closed'); }
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const source of [...this.sources]) source.flush();
  }
}

const originalGlobals = new Map<string, PropertyDescriptor | undefined>();
let timers: Map<number, () => void>;
let contexts: MockContext[];
let fixtures: GameAudio[];
let documentState: { hidden: boolean };
let timerSequence = 0;

function replaceGlobal(key: string, value: unknown): void {
  originalGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
}

beforeEach(() => {
  contexts = [];
  fixtures = [];
  timers = new Map();
  timerSequence = 0;
  documentState = { hidden: false };
  const storage = new Map<string, string>();
  replaceGlobal('window', { AudioContext: MockContext });
  replaceGlobal('document', documentState);
  replaceGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
  });
  replaceGlobal('setInterval', ((callback: () => void, delay: number) => {
    assert.equal(delay, 32, 'the music clock keeps its independent 32 ms tick');
    const id = ++timerSequence;
    timers.set(id, callback);
    return id;
  }) as typeof setInterval);
  replaceGlobal('clearInterval', ((id: number) => { timers.delete(id); }) as typeof clearInterval);
});

afterEach(() => {
  try {
    for (const audio of fixtures) audio.dispose();
    for (const context of contexts) {
      context.advance(1);
      assert.equal(context.listeners.size, 0, 'context state listeners are removed on dispose');
      assert.equal(context.sources.size, 0, 'all continuous and transient sources are released');
    }
    assert.equal(timers.size, 0, 'no music scheduler survives the fixture');
  } finally {
    for (const [key, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    originalGlobals.clear();
  }
});

async function setup(): Promise<{ audio: GameAudio; context: MockContext }> {
  const audio = new GameAudio();
  fixtures.push(audio);
  await audio.unlock();
  const context = contexts.at(-1)!;
  // GameAudio itself owns exactly the three engine oscillators and two noise
  // beds; the music transport's voices are tracked separately by RallyMusic.
  assert.equal(internals(audio).sources.size, 5, 'five continuous race beds start with the graph');
  audio.setPhase('racing');
  pump(context, 0.2);
  return { audio, context };
}

/** Advance the audio clock and run the mocked scheduler ticks, like the real pump. */
function pump(context: MockContext, seconds: number): void {
  const until = context.currentTime + seconds;
  while (context.currentTime < until - 1e-9) {
    context.currentTime = Math.min(until, context.currentTime + 0.032);
    for (const source of [...context.sources]) source.flush();
    for (const callback of [...timers.values()]) callback();
    for (const source of [...context.sources]) source.flush();
  }
}

function playSources(audio: GameAudio, context: MockContext, type: Parameters<GameAudio['play']>[0]): MockSource[] {
  const offset = context.started.length;
  audio.play(type);
  return context.started.slice(offset) as MockSource[];
}

function internals(audio: GameAudio): {
  sources: Set<MockSource>;
  oneShots: Map<MockSource, () => void>;
  master: MockNode | null;
} {
  return audio as unknown as ReturnType<typeof internals>;
}

function musicSnapshot(audio: GameAudio) {
  return audio.snapshot.music!;
}

// A1: pause cuts every race cue immediately, freezes the transport with no
// catch-up notes, and resume reconnects exactly one scheduler at the new phase.
test('A1 pause stops cues and music without backlog; resume reconnects one transport', async () => {
  const { audio, context } = await setup();
  assert.equal(musicSnapshot(audio).timerActive, true);
  assert.equal(timers.size, 1);
  pump(context, 0.6);
  // Read a FRESH snapshot: snapshot objects are point-in-time copies.
  const notesAtPause = musicSnapshot(audio).scheduledNotes;

  // A warning's second pulse is scheduled 130 ms in the future.
  const warning = playSources(audio, context, 'warning');
  assert.equal(warning.length, 2);
  assert.ok(warning[1].startTime > context.currentTime);

  audio.setPhase('paused');
  assert.ok(warning.every(source => source.disconnected && source.onended === null),
    'pending and sounding pulses are torn down synchronously');
  assert.ok(warning.every(source => source.stopTime === context.currentTime),
    'the not-yet-started pulse is stopped at once, not after its delay');
  assert.equal(musicSnapshot(audio).timerActive, false);
  assert.equal(timers.size, 0);

  // Engine beds must target silence through the same update path used per frame.
  audio.update(140, true, true, false);
  const engineGain = (audio as unknown as { engineGain: MockNode | null }).engineGain;
  assert.equal(engineGain?.gain.lastTarget(), 0, 'engine gain follows the inactive paused frame');

  pump(context, 2);
  assert.equal(musicSnapshot(audio).activeSources, 0, 'faded music voices fully release');
  assert.equal(musicSnapshot(audio).scheduledNotes, notesAtPause, 'no notes are scheduled while paused');

  // Resume at racing speed/boost/drift: one transport returns and music joins.
  const resumeOffset = context.started.length;
  audio.setPhase('racing');
  assert.equal(timers.size, 1, 'resume starts exactly one scheduler');
  assert.equal(musicSnapshot(audio).mode, 'racing');
  audio.update(150, true, true, true);
  assert.ok(musicSnapshot(audio).intensity > 0, 'music intensity reconnects to current driving state');
  const resumeTime = context.currentTime;
  pump(context, 0.35);
  assert.ok(musicSnapshot(audio).scheduledNotes > notesAtPause, 'fresh music notes are scheduled after resume');
  const afterResume = context.started.slice(resumeOffset) as MockSource[];
  assert.ok(afterResume.every(source => source.startTime >= resumeTime - 0.001),
    'resume schedules only forward-looking notes, never a backlog');

  // A key cue after resume is playable again.
  const lap = playSources(audio, context, 'lap');
  assert.ok(lap.length >= 3, 'lap cue fires after resume');
  pump(context, 1);
  assert.ok(lap.every(source => source.disconnected));
});

// A2/A4: dozens of full background/return and pause cycles never stack
// schedulers, grow voice sets, or leave transient sources behind.
test('A2/A4 repeated hide-return and pause cycles keep one scheduler and bounded resources', async () => {
  const { audio, context } = await setup();
  for (let cycle = 0; cycle < 48; cycle++) {
    // Full background path: hidden tab + lost focus + auto-pause.
    documentState.hidden = true;
    audio.setFocused(false);
    audio.setPhase('paused');
    pump(context, 0.04);
    assert.equal(timers.size, 0, `cycle ${cycle}: background stops the scheduler`);
    assert.equal(musicSnapshot(audio).timerActive, false);

    // Return: visible/focused, player resumes the race.
    documentState.hidden = false;
    audio.setFocused(true);
    audio.setPhase('racing');
    assert.ok(timers.size <= 1, `cycle ${cycle}: at most one scheduler after return`);
    pump(context, 0.05);
    assert.equal(timers.size, 1, `cycle ${cycle}: exactly one scheduler`);
    assert.ok(musicSnapshot(audio).activeSources < 70,
      `cycle ${cycle}: bounded polyphony (${musicSnapshot(audio).activeSources})`);
    assert.equal(internals(audio).oneShots.size, 0, `cycle ${cycle}: no one-shots linger`);
    assert.equal(internals(audio).sources.size, 5, `cycle ${cycle}: only the five continuous beds remain`);
  }
  pump(context, 1);
  assert.ok(musicSnapshot(audio).activeSources < 75);
  assert.equal(internals(audio).sources.size, 5);
});

// A3: master mute and the music-only switch are independent preferences and
// never overwrite each other across pause/resume or visibility transitions.
test('A3 master mute and music toggle stay independent through combined transitions', async () => {
  const { audio } = await setup();
  const music = () => musicSnapshot(audio);
  const master = () => internals(audio).master!;

  // Master mute first, then music disabled: both preferences persist.
  audio.setMuted(true);
  assert.equal(audio.muted, true);
  assert.equal(master().gain.lastTarget(), 0);
  assert.equal(music().timerActive, false, 'mute gates the music transport');
  audio.setMusicEnabled(false);
  assert.equal(audio.musicEnabled, false);
  assert.equal(audio.muted, true, 'music switch does not change master mute');

  // Unmute: the music preference (off) must win.
  audio.setMuted(false);
  assert.equal(master().gain.lastTarget(), 0.66);
  assert.equal(audio.muted, false);
  assert.equal(audio.musicEnabled, false);
  assert.equal(music().timerActive, false, 'unmuting must not re-enable music the user turned off');

  // Turning music back on while audible restarts the single transport.
  audio.setMusicEnabled(true);
  assert.equal(audio.musicEnabled, true);
  assert.equal(music().timerActive, true);
  assert.equal(timers.size, 1);

  // Reverse ordering: music off, then mute on/off; music stays off.
  audio.setMusicEnabled(false);
  audio.setMuted(true);
  audio.setMuted(false);
  assert.equal(audio.musicEnabled, false);
  assert.equal(audio.muted, false);
  assert.equal(music().timerActive, false);

  // Music on while muted must stay silent/stopped; unmuting reconnects it.
  audio.setMusicEnabled(true);
  audio.setMuted(true);
  assert.equal(music().timerActive, false);
  audio.setMuted(false);
  assert.equal(music().timerActive, true);
  assert.equal(timers.size, 1);

  // Preferences survive pause/resume and focus changes without being rewritten.
  audio.setMusicEnabled(false);
  audio.setMuted(true);
  audio.setPhase('paused');
  audio.setFocused(false);
  documentState.hidden = true;
  documentState.hidden = false;
  audio.setFocused(true);
  audio.setPhase('racing');
  assert.equal(audio.musicEnabled, false);
  assert.equal(audio.muted, true);
  audio.setMuted(false);
  assert.equal(music().timerActive, false, 'still music-off after the combined cycle');
  audio.setMusicEnabled(true);
  assert.equal(music().timerActive, true);
});

// A5: every key race cue is blocked while paused and can fire exactly once
// after resume; suppressed cues are never queued for later replay.
test('A5 finish/lap/item/hit cues are not swallowed and fire after resume', async () => {
  const { audio, context } = await setup();
  const keyCues = ['finish', 'lap', 'pickup', 'hit'] as const;

  for (const cue of keyCues) {
    pump(context, 1); // clear per-cue cooldowns
    const sources = playSources(audio, context, cue);
    assert.ok(sources.length > 0, `${cue} creates its layered cue`);
    pump(context, 2);
    assert.ok(sources.every(source => source.disconnected), `${cue} releases its nodes`);
  }

  // A cue attempted during pause allocates nothing and is not queued.
  audio.setPhase('paused');
  const nodeCount = context.nodes.length;
  for (const cue of keyCues) assert.equal(playSources(audio, context, cue).length, 0);
  assert.equal(context.nodes.length, nodeCount, 'paused cues allocate no nodes');
  pump(context, 2);

  // Resume and trigger the same key events as the simulation would after a
  // pause: each must be audible exactly once.
  audio.setPhase('racing');
  for (const cue of keyCues) {
    pump(context, 1);
    const sources = playSources(audio, context, cue);
    assert.ok(sources.length > 0, `${cue} works again after resume`);
    pump(context, 2);
  }
  assert.equal(internals(audio).oneShots.size, 0);
});

// A6: a long race with dense cue storms and mid-race churn keeps active
// sources under a hard ceiling and releases everything at the end.
test('A6 a full noisy race stays polyphony-bounded and releases all sources', async () => {
  const { audio, context } = await setup();
  let peakAudioSources = 0;
  let peakMusicSources = 0;
  const cueCycle = ['collision', 'pickup', 'fire', 'warning', 'hitConfirm', 'driftReady', 'charged', 'lap'] as const;
  for (let frame = 0; frame < 240; frame++) {
    pump(context, 0.05);
    audio.update(40 + (frame % 80), frame % 7 === 0, frame % 5 === 0, true);
    if (frame % 6 === 0) playSources(audio, context, cueCycle[Math.floor(frame / 6) % cueCycle.length]);
    if (frame === 90) { audio.setPhase('paused'); pump(context, 0.2); audio.setPhase('racing'); }
    peakAudioSources = Math.max(peakAudioSources, internals(audio).sources.size);
    peakMusicSources = Math.max(peakMusicSources, musicSnapshot(audio).activeSources);
    assert.ok(musicSnapshot(audio).activeSources < 80, `music polyphony ceiling at frame ${frame}`);
  }
  assert.ok(peakMusicSources < 80, `music peak ${peakMusicSources}`);
  // Five continuous beds plus at most one short layered cue at a sample point.
  assert.ok(peakAudioSources <= 5 + 8, `audio source ceiling, observed ${peakAudioSources}`);
  // Stop the music gate and let the mocked clock flush every release callback.
  audio.setMusicEnabled(false);
  pump(context, 1);
  assert.equal(musicSnapshot(audio).activeSources, 0, 'music voices release after the storm');
  assert.equal(internals(audio).oneShots.size, 0);
  assert.equal(internals(audio).sources.size, 5);
});

// The async AudioContext statechange race: suspension tears the transport down
// and a later running state cannot override the user's disabled-music choice.
test('context suspend/resume converges with the music preference and one scheduler', async () => {
  const { audio, context } = await setup();
  assert.equal(timers.size, 1);

  context.setState('suspended');
  assert.equal(musicSnapshot(audio).timerActive, false);
  assert.equal(timers.size, 0);
  assert.equal(playSources(audio, context, 'lap').length, 0, 'no cues schedule while suspended');

  context.setState('running');
  assert.equal(timers.size, 1, 'resume rebuilds the single transport when music is wanted');
  pump(context, 0.2);

  audio.setMusicEnabled(false);
  assert.equal(timers.size, 0);
  context.setState('suspended');
  context.setState('running');
  assert.equal(timers.size, 0, 'context resume cannot restart music the user disabled');

  audio.setMusicEnabled(true);
  assert.equal(timers.size, 1);
});
