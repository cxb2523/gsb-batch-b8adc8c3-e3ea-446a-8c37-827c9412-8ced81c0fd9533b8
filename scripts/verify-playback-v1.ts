/**
 * Headless verification for the procedural (v1) SynthesisEngine transport used
 * by the share page (/play) and embeds. Exercises offset start, seek, stop and
 * end-of-song behaviour against a mock Web Audio API.
 *
 * Run: npm run verify:playback:v1
 */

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
  connect() { return this; }
  disconnect() { return; }
  start() { /* noop */ }
  stop() { /* noop */ }
}

class MockGain extends MockNode { gain = new MockParam(); }
class MockOsc extends MockNode { type = 'sine'; frequency = new MockParam(); detune = new MockParam(); }
class MockFill extends MockNode {
  type = 'lowpass'; frequency = new MockParam(); Q = new MockParam(); gain = new MockParam();
}

class MockContext {
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = new MockNode();
  sampleRate = 44100;
  createGain() { return new MockGain(); }
  createOscillator() { return new MockOsc(); }
  createBiquadFilter() { return new MockFill(); }
  resume() { this.state = 'running'; return Promise.resolve(); }
}

(globalThis as any).AudioContext = function () { return new MockContext(); } as unknown as typeof AudioContext;
// The engine schedules with window.setInterval; alias it to Node's timer.
(globalThis as any).window = globalThis;

const { SynthesisEngine } = await import('../src/synthesis/SynthesisEngine.ts');

const features = {
  medianPitch: 60, pitchRange: 24, noteDensity: 1, polyphonyRatio: 0.1,
  averageDuration: 0.5, repetitionScore: 0.5, isMonophonic: true,
  hasPhraseContinuity: true, register: 'mid' as const,
};

function assignment(): any {
  const events = [] as Array<{ time: number; duration: number; pitch: number; velocity: number; track: number }>;
  for (let i = 0; i < 10; i++) {
    events.push({ time: i * 0.5, duration: 0.4, pitch: 60 + i, velocity: 0.8, track: 0 });
  }
  return { role: 'melody', sourceTrack: 0, events, chords: [], confidence: 1, features };
}

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`PASS  ${name}`);
  else { failures++; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const ctx = new MockContext();
const engine = new SynthesisEngine(ctx as unknown as AudioContext, {
  lookaheadTime: 0.1, scheduleInterval: 25, fadeTime: 0.05, maxOscillators: 8,
});
engine.setupLayers([assignment()]);

check('duration is positive', engine.getDuration() > 0, `dur=${engine.getDuration()}`);

// Start at 40% and confirm reported position matches immediately.
ctx.currentTime = 5;
engine.startAt(0.4);
const expected = 0.4 * engine.getDuration();
check('startAt reports the requested offset', Math.abs(engine.getCurrentTime() - expected) < 0.02, `got=${engine.getCurrentTime()} want=${expected}`);
check('startAt progress matches', Math.abs(engine.getProgress() - 0.4) < 0.01, `p=${engine.getProgress()}`);

// Advance and seek; position should jump exactly to the new target with no lag.
ctx.currentTime = 5.5;
engine.seek(0.8);
const seekTarget = 0.8 * engine.getDuration();
check('seek reports new position immediately', Math.abs(engine.getCurrentTime() - seekTarget) < 0.02, `got=${engine.getCurrentTime()} want=${seekTarget}`);

// Stop remembers position rather than collapsing to 0.
ctx.currentTime = 6.0;
const beforeStop = engine.getCurrentTime();
engine.stop();
check('stop does not reset position', Math.abs(engine.getCurrentTime() - beforeStop) < 1e-6, `before=${beforeStop} after=${engine.getCurrentTime()}`);
check('stop clears isPlaying', !engine.getIsPlaying());

// Seeking while stopped is a no-op (resume passes progress to startAt).
engine.seek(0.1);
check('seek while stopped does not restart', !engine.getIsPlaying());

// Restarting at 0 begins from 0.
ctx.currentTime = 7;
engine.startAt(0);
check('startAt(0) reports 0', Math.abs(engine.getCurrentTime()) < 0.02, `got=${engine.getCurrentTime()}`);

// Run well past the song end and confirm position keeps increasing (no
// per-role loop that would reset startTime to 0 and drop the position).
ctx.currentTime = 7 + engine.getDuration() + 3;
engine.seek(0.99);
const nearEnd = engine.getCurrentTime();
ctx.currentTime += 2;
const pastEnd = engine.getCurrentTime();
check('position never resets after the end', pastEnd >= nearEnd, `near=${nearEnd} past=${pastEnd}`);

engine.stop();
console.log(failures === 0 ? '\nALL V1 CHECKS PASSED' : `\n${failures} V1 CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
