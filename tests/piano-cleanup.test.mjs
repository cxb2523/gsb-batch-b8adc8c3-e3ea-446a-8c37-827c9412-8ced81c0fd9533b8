import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTs } from './load-ts.mjs';

const { GrandAudio } = await loadTs('../lib/piano-audio.ts');
const { PianoState } = await loadTs('../lib/piano-state.ts');
const { PianoTransport } = await loadTs('../lib/piano-transport.ts');

const events = new EventTarget();
globalThis.document = events;
document.hidden = false;
let draw;
globalThis.requestAnimationFrame = (fn) => { draw = fn; return 1; };
globalThis.cancelAnimationFrame = () => {};

/** Minimal Web Audio mock tracking voice lifecycle and gain automation. */
function mockContext() {
  const sources = [];
  const gains = [];
  const param = () => {
    const p = {
      value: 0,
      held: 0,
      values: [],
      ramps: [],
      setValueAtTime(v) { p.value = v; p.values.push(v); },
      cancelScheduledValues() { p.cancelled = (p.cancelled ?? 0) + 1; },
      cancelAndHoldAtTime() { p.held++; },
      exponentialRampToValueAtTime(v, t) { p.ramps.push([v, t]); },
      linearRampToValueAtTime(v, t) { p.ramps.push([v, t]); },
      setTargetAtTime() {},
    };
    return p;
  };
  const context = {
    currentTime: 0,
    state: 'running',
    sampleRate: 44100,
    destination: {},
    createBufferSource() {
      const s = {
        buffer: null,
        playbackRate: { value: 1 },
        startedAt: null,
        stops: [],
        onended: null,
        connect() {},
        disconnect() {},
        start(at) { s.startedAt = at; },
        stop(t) { s.stops.push(t); queueMicrotask(() => s.onended?.()); },
      };
      sources.push(s);
      return s;
    },
    createGain() {
      const g = { gain: param(), connect() {}, disconnect() {} };
      gains.push(g.gain);
      return g;
    },
    createBiquadFilter: () => ({ type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() {}, disconnect() {} }),
    createStereoPanner: () => ({ pan: { value: 0 }, connect() {}, disconnect() {} }),
    createBuffer: (channels, length, rate) => ({ duration: length / rate }),
  };
  return { context, sources, gains };
}

function readyAudio() {
  const mock = mockContext();
  const audio = new GrandAudio();
  audio.context = mock.context;
  audio.status = 'ready';
  audio.input = {};
  for (let midi = 21; midi <= 108; midi++) audio.buffers.set(midi, { duration: 8 });
  return { audio, ...mock };
}

test('cancelScore fades only score voices; manual voices keep ringing', async () => {
  const { audio, sources, gains } = readyAudio();
  audio.attack(60, 0.8, false);
  audio.scheduleNote({ midi: 64, time: 0, release: 5, velocity: 0.8, soft: false }, 0);
  audio.scheduleNote({ midi: 67, time: 0, release: 5, velocity: 0.8, soft: false }, 0);
  assert.equal(audio.voices.size, 3);
  audio.cancelScore();
  const voices = [...audio.voices.values()];
  assert.equal(voices.filter((v) => v.score && v.released).length, 2, 'score voices released');
  assert.equal(voices.filter((v) => !v.score && v.released).length, 0, 'manual voice untouched');
  assert.equal(sources[0].stops.length, 0, 'manual source not stopped');
  assert.ok(sources[1].stops.length >= 2 && sources[2].stops.length >= 2, 'score sources cancelled');
  assert.ok(gains[1].held >= 1 && gains[2].held >= 1, 'fades hold the sounding level');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.voices.size, 1, 'ended score voices are removed from the map');
  audio.silenceManual();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.voices.size, 0, 'all voices released after manual silence');
});

test('silenceManual stops only manual voices; the score keeps playing', async () => {
  const { audio, sources } = readyAudio();
  audio.attack(60, 0.8, false);
  audio.scheduleNote({ midi: 64, time: 0, release: 5, velocity: 0.8, soft: false }, 0);
  audio.silenceManual();
  const voices = [...audio.voices.values()];
  assert.equal(voices.filter((v) => !v.score && v.released).length, 1);
  assert.equal(voices.filter((v) => v.score && !v.released).length, 1, 'score voice still ringing');
  assert.equal(sources[0].stops.length, 1, 'manual source stopped');
  assert.equal(sources[1].stops.length, 1, 'score source keeps only its natural stop');
  audio.cancelScore();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.voices.size, 0);
});

test('manual retrigger never touches a sounding score voice of the same pitch', () => {
  const { audio, sources } = readyAudio();
  audio.scheduleNote({ midi: 60, time: 0, release: 5, velocity: 0.8, soft: false }, 0);
  audio.attack(60, 0.8, false);
  audio.attack(60, 0.9, false);
  const scoreVoice = [...audio.voices.values()].find((v) => v.score);
  assert.ok(scoreVoice && !scoreVoice.released, 'score voice of the same pitch keeps ringing');
  assert.equal(sources[0].stops.length, 1, 'score source keeps only its natural stop');
  const manual = [...audio.voices.values()].filter((v) => !v.score);
  assert.equal(manual.filter((v) => v.released).length, 1, 'previous manual voice retriggered');
  assert.equal(manual.filter((v) => !v.released).length, 1, 'new manual voice sounding');
  audio.cancelScore();
  audio.silenceManual();
});

test('voice count stays bounded and resources are released after repeated cycles', async () => {
  const { audio } = readyAudio();
  for (let cycle = 0; cycle < 60; cycle++) {
    for (let i = 0; i < 12; i++) audio.scheduleNote({ midi: 48 + i, time: 0, release: 0.2, velocity: 0.8, soft: false }, 0);
    for (let i = 0; i < 12; i++) audio.attack(48 + i, 0.8, false);
    audio.cancelScore();
    audio.silenceManual();
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.voices.size, 0, 'no voice leaks after 60 play/stop cycles');
  // Manual retriggering is capped: 200 attacks must not accumulate voices.
  for (let i = 0; i < 200; i++) audio.attack(60, 0.8, false);
  const manual = [...audio.voices.values()].filter((v) => !v.score);
  assert.ok(manual.length <= 80, `manual voices capped, got ${manual.length}`);
  audio.silenceManual();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.voices.size, 0);
});

test('natural finish fades score tails and resets demo pedals, manual state untouched', () => {
  const fades = [];
  const audio = {
    context: { currentTime: 0 },
    cancelScore: (seconds) => fades.push(seconds),
    scheduleNote() {},
  };
  const demo = new PianoState({ attack() {}, release() {}, silence() {} });
  const manual = new PianoState({ attack() {}, release() {}, silence() {} });
  manual.noteOn(55, 'key:KeyA');
  manual.pedal(2, true, 'key:Space');
  const transport = new PianoTransport(audio, demo);
  const score = {
    duration: 2,
    voices: [{ midi: 60, time: 0, release: 2, velocity: 0.8, soft: false }],
    events: [
      { type: 'on', midi: 60, time: 0, velocity: 0.8, id: 'demo:0' },
      { type: 'pedal', index: 2, down: true, time: 0, id: 'demo:pedal' },
      { type: 'off', midi: 60, time: 2, id: 'demo:0' },
    ],
  };
  try {
    let finished = false;
    transport.play(score, () => {}, () => { finished = true; }, 0);
    draw();
    assert.ok(demo.pedals[2], 'demo sustain engaged during playback');
    audio.context.currentTime = 3;
    draw();
    assert.ok(finished, 'finish callback fired');
    assert.equal(fades.at(-1), 0.6, 'score tails fade gently instead of lingering');
    assert.ok(!demo.pedals[2], 'demo pedal returned to rest');
    assert.ok(!demo.held.has(60), 'demo notes released');
    assert.ok(manual.pedals[2], 'user-held pedal stays down');
    assert.ok(manual.held.has(55), 'user-held note stays held');
  } finally {
    transport.stop();
  }
});

test('pause and seek cancel score audio immediately with a short fade', () => {
  const fades = [];
  const audio = {
    context: { currentTime: 10 },
    cancelScore: (seconds) => fades.push(seconds),
    scheduleNote() {},
  };
  const demo = new PianoState({ attack() {}, release() {}, silence() {} });
  const transport = new PianoTransport(audio, demo);
  const score = {
    duration: 30,
    voices: [{ midi: 60, time: 0, release: 20, velocity: 0.8, soft: false }],
    events: [{ type: 'pedal', index: 1, down: true, time: 0, id: 'demo:pedal' }],
  };
  try {
    transport.play(score, () => {}, () => {}, 0);
    draw();
    assert.ok(demo.pedals[1]);
    transport.pause();
    assert.equal(fades.at(-1), 0.025, 'pause cancels score audio at once');
    assert.ok(!demo.pedals[1], 'demo pedal reset on pause');
    transport.play(score, () => {}, () => {}, 0, 12);
    assert.equal(fades.filter((f) => f === 0.025).length >= 2, true, 'seek cancels previous score audio');
  } finally {
    transport.stop();
  }
});
