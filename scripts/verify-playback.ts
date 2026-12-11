/**
 * Headless verification harness for playback pause/resume/seek/export.
 *
 * Runs the real GameBoyPlayer against a mock Web Audio API so scheduling and
 * position logic can be asserted deterministically. Run with:
 *   node --import ./scripts/ts-register.mjs scripts/verify-playback.ts
 */

interface ScheduledNote {
  channel: string;
  midiNote: number;
  start: number;
  duration: number;
}

class MockParam {
  value = 0;
  setValueAtTime() { return this; }
  linearRampToValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
  cancelScheduledValues() { return this; }
  setTargetAtTime() { return this; }
  setValueCurveAtTime() { return this; }
}

class MockNode {
  onended: (() => void) | null = null;
  private listeners: Array<() => void> = [];
  connect() { return this; }
  disconnect() { return; }
  addEventListener(_t: string, cb: () => void) { this.listeners.push(cb); }
  emitEnded() { this.onended?.(); this.listeners.forEach((l) => l()); }
}

class MockGain extends MockNode { gain = new MockParam(); }

class MockOscillator extends MockNode {
  type = 'sine';
  frequency = new MockParam();
  detune = new MockParam();
  setPeriodicWave() { /* noop */ }
  start(_t?: number) { /* noop */ }
  stop(_t?: number) { /* scheduled end ignored in mock */ }
}

class MockBufferSource extends MockNode {
  buffer: unknown = null;
  loop = false;
  start(_t?: number) { /* noop */ }
  stop(_t?: number) { /* noop */ }
}

class MockFilter extends MockNode {
  type = 'lowpass';
  frequency = new MockParam();
  Q = new MockParam();
  gain = new MockParam();
}

class MockCompressor extends MockNode {
  threshold = new MockParam();
  knee = new MockParam();
  ratio = new MockParam();
  attack = new MockParam();
  release = new MockParam();
}

class MockWaveShaper extends MockNode {
  curve: unknown = null;
  oversample = 'none';
}

class MockBuffer {
  constructor(public numberOfChannels: number, public length: number, public sampleRate: number) {}
  getChannelData() { return new Float32Array(this.length); }
}

class MockContext {
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = new MockNode();
  sampleRate = 22050;
  baseLatency = 0;
  outputLatency = 0;
  constructor(public scheduled: ScheduledNote[] = []) {}

  createGain() { return new MockGain(); }
  createOscillator() { return new MockOscillator(); }
  createBufferSource() { return new MockBufferSource(); }
  createBiquadFilter() { return new MockFilter(); }
  createWaveShaper() { return new MockWaveShaper(); }
  createDynamicsCompressor() { return new MockCompressor(); }
  createBuffer(ch: number, len: number, sr: number) { return new MockBuffer(ch, len, sr); }
  createScriptProcessor() { return new MockNode(); }
  createPeriodicWave() { return {}; }
  createChannelSplitter() { return new MockNode(); }
  createChannelMerger() { return new MockNode(); }
  createAnalyser() { return new MockNode(); }
  resume() { this.state = 'running'; return Promise.resolve(); }
}

class MockOfflineContext extends MockContext {
  constructor(public channels: number, public length: number, sr: number, scheduled: ScheduledNote[]) {
    super(scheduled);
    this.sampleRate = sr;
  }
  startRendering() {
    const buf = new MockBuffer(this.channels, this.length, this.sampleRate);
    return Promise.resolve(buf);
  }
}

// ---- Install mocks globally before importing anything that touches Web Audio.
const realScheduled: ScheduledNote[] = [];

(globalThis as any).AudioContext = function () {
  return new MockContext(realScheduled);
} as unknown as typeof AudioContext;

(globalThis as any).OfflineAudioContext = function (channels: number, length: number, sr: number) {
  return new MockOfflineContext(channels, length, sr, realScheduled);
} as unknown as typeof OfflineAudioContext;

// Patch scheduleNote on GameBoyAPU prototype to record notes.
const { GameBoyAPU } = await import('../src-v2/audio/apu/APU.ts');
const origSchedule = GameBoyAPU.prototype.scheduleNote;
GameBoyAPU.prototype.scheduleNote = function (note: any) {
  realScheduled.push({
    channel: note.channel,
    midiNote: note.midiNote,
    start: note.startTime,
    duration: note.duration,
  });
  // Do not call into the real APU (mock context is enough for scheduling tests)
};

const { GameBoyPlayer } = await import('../src-v2/core/GameBoyPlayer.ts');

// Build a tiny deterministic "MIDI" by bypassing the parser: we drive the
// player's prepared state directly via prepareMIDI replacement is complex, so
// instead exercise the scheduling primitive against a hand-built song using a
// synthesized Standard MIDI File.
import { noteEventsToMidiBytes } from '../src/utils/export.ts';

function buildMidi(): ArrayBuffer {
  const events = [
    { time: 0, duration: 0.5, pitch: 60, velocity: 0.8, track: 0 },
    { time: 0.5, duration: 0.5, pitch: 62, velocity: 0.8, track: 0 },
    { time: 1.0, duration: 2.0, pitch: 64, velocity: 0.8, track: 0 }, // long held note
    { time: 1.5, duration: 0.5, pitch: 65, velocity: 0.8, track: 0 },
    { time: 2.0, duration: 0.5, pitch: 67, velocity: 0.8, track: 0 },
    { time: 2.5, duration: 0.5, pitch: 69, velocity: 0.8, track: 0 },
  ];
  const bytes = noteEventsToMidiBytes(events, 480, 120);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

const ctx = new MockContext(realScheduled);
const player = new GameBoyPlayer({ autoResume: false }, ctx as unknown as AudioContext);

const info = player.prepareMIDI(buildMidi());
check('prepare reports a positive duration', info.duration > 0, `duration=${info.duration}`);
check('prepare reports notes', info.noteCount > 0, `notes=${info.noteCount}`);

function songStarts(): number[] {
  return realScheduled.map((n) => n.start).sort((a, b) => a - b);
}

// --- First play from 0: everything scheduled, no duplicates.
realScheduled.length = 0;
ctx.currentTime = 10;
player.playFrom(0);
const firstStarts = songStarts();
check('play from 0 schedules notes', firstStarts.length > 0, `count=${firstStarts.length}`);

// --- Pause then resume from the paused position.
ctx.currentTime = 10; // advance handled below
player.playFrom(0);
// advance clock 1.2s (past the long note at 1.0, before 1.5)
ctx.currentTime = 10 + 1.2;
const pausedAt = player.getElapsedTime();
player.stop();
const heldAfterStop = player.getElapsedTime();
check('stop remembers position', Math.abs(heldAfterStop - pausedAt) < 0.25, `pausedAt=${pausedAt}, held=${heldAfterStop}`);

// resume from pausedAt
realScheduled.length = 0;
const resumeOrigin = 20;
ctx.currentTime = resumeOrigin;
player.playFrom(pausedAt);
// Recorded start = (origin + lead - offset) + songTime, so recover songTime.
const LEAD = 0.1;
const resumedStarts = realScheduled
  .map((n) => ({ start: n.start - resumeOrigin + pausedAt - LEAD, dur: n.duration }))
  .filter((n) => n.start < pausedAt + 3)
  .sort((a, b) => a.start - b.start);

// Every resumed onset should be >= pausedAt, and a note spanning the pause
// point should be re-entered at the pause point with reduced duration.
check(
  'resume does not schedule notes before the pause point',
  resumedStarts.every((n) => n.start >= pausedAt - 1e-3),
  JSON.stringify(resumedStarts.slice(0, 3))
);
check(
  'resume re-enters held note at pause point',
  resumedStarts.some((n) => Math.abs(n.start - pausedAt) < 1e-3 && n.dur < 2.0),
  JSON.stringify(resumedStarts.slice(0, 3))
);

// --- Seek while playing should reset position and not duplicate.
ctx.currentTime = 30;
player.playFrom(0);
ctx.currentTime = 30 + 0.7;
player.playFrom(1.0); // seek to 1.0s
const seekPos = player.getElapsedTime();
check('seek reports the requested position', Math.abs(seekPos - 1.0) < 0.25, `pos=${seekPos}`);

// --- Export should render a buffer (from song start) without needing play.
const exported = await player.renderToBuffer(22050, 30);
check('export returns a buffer', exported != null);
check('export buffer is capped at 30s', exported != null && exported.length <= Math.ceil(30.5 * 22050) + 1, `len=${exported?.length}`);

// --- Export must start at the beginning of the song even after seeking mid-way.
realScheduled.length = 0;
ctx.currentTime = 60;
player.playFrom(2.0); // live position is 2s
const liveScheduled = realScheduled.length;
realScheduled.length = 0;
await player.renderToBuffer(22050, 30);
const exportNotes = realScheduled.map((n) => n.start).sort((a, b) => a - b);
check('export schedules its own notes', exportNotes.length > 0, `count=${exportNotes.length}`);
check('export starts at song beginning regardless of live position', exportNotes[0] < 0.05, `first=${exportNotes[0]}`);
check('live playback was not disturbed by export', liveScheduled > 0 && player.getIsPlaying(), `live=${liveScheduled}`);

// --- Timbre sync: mutating the live APU's channel settings must be reflected
// in the exported render (same duty/preset/mode), and export must not disturb
// live playback state.
{
  const apu = player.getAPU();
  apu.setPulseDuty('p1', 0);
  apu.setWavePreset('w1', 'pad');
  apu.setChannelVolume('p2', 0); // simulate a muted channel
  const beforeDuty = apu.getPulseChannel('p1')!.getDutyCycle();

  const captured: Array<{ duty: number | undefined; preset: string | undefined }> = [];
  const { GameBoyAPU } = await import('../src-v2/audio/apu/APU.ts');
  const origSetDuty = GameBoyAPU.prototype.setPulseDuty;
  const origSetPreset = GameBoyAPU.prototype.setWavePreset;
  GameBoyAPU.prototype.setPulseDuty = function (id: any, duty: any) {
    if (id === 'p1') captured.push({ duty, preset: undefined });
    return origSetDuty.call(this, id, duty);
  };
  GameBoyAPU.prototype.setWavePreset = function (id: any, preset: any) {
    if (id === 'w1') captured.push({ duty: undefined, preset });
    return origSetPreset.call(this, id, preset);
  };
  realScheduled.length = 0;
  await player.renderToBuffer(22050, 30);
  GameBoyAPU.prototype.setPulseDuty = origSetDuty;
  GameBoyAPU.prototype.setWavePreset = origSetPreset;

  check('export copies pulse duty from live APU', captured.some((c) => c.duty === beforeDuty), JSON.stringify(captured.slice(0, 3)));
  check('export copies wave preset from live APU', captured.some((c) => c.preset === 'pad'), JSON.stringify(captured.slice(0, 3)));
  check('export skips muted-channel notes', !realScheduled.some((n) => n.channel === 'p2'));

  // Restore for later checks.
  apu.setChannelVolume('p2', 0.12);
  apu.setPulseDuty('p1', 2);
  apu.setWavePreset('w1', 'bass');
}

// --- Export must include every note in the clip (no decimation) so it matches
// what playback sounds like, and finish quickly.
{
  const dense = new GameBoyPlayer({ autoResume: false }, new MockContext([]) as unknown as AudioContext);
  const denseEvents = [] as Array<{ time: number; duration: number; pitch: number; velocity: number; track: number }>;
  // Melodic (not percussive) so the track maps to an audible channel rather
  // than the muted noise channel.
  for (let i = 0; i < 4000; i++) {
    denseEvents.push({ time: i * 0.005, duration: 0.4, pitch: 55 + (i % 20), velocity: 0.7, track: 0 });
  }
  const denseBytes = noteEventsToMidiBytes(denseEvents, 480, 120);
  dense.prepareMIDI(denseBytes.buffer.slice(denseBytes.byteOffset, denseBytes.byteOffset + denseBytes.byteLength) as ArrayBuffer);
  realScheduled.length = 0;
  const t0 = Date.now();
  await dense.renderToBuffer(22050, 30);
  const elapsedMs = Date.now() - t0;
  check('dense export includes all notes under 30s (no decimation)', realScheduled.length >= 4000, `scheduled=${realScheduled.length}`);
  check('dense export completes quickly', elapsedMs < 5000, `elapsed=${elapsedMs}ms`);
}

// --- Repeated playback must not grow scheduled state unboundedly.
const before = realScheduled.length;
for (let i = 0; i < 50; i++) {
  ctx.currentTime = 100 + i * 10;
  player.playFrom(0);
}
const after = realScheduled.length;
check('repeated playback does not accumulate schedule cache', after - before < 1000, `grew by ${after - before}`);

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
