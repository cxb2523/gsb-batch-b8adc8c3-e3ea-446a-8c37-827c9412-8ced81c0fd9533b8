import { afterAll, beforeAll, expect, test, vi } from 'vitest';

// The analyser runs in an AudioWorkletGlobalScope. These stand in for what that scope
// provides, so the processor can be driven a block at a time.
const RATE = 48000;
const BLOCK = 128;
const WIDTH = 128;
let Processor = null;

beforeAll(async () => {
  vi.stubGlobal('sampleRate', RATE);
  vi.stubGlobal('currentFrame', 0);
  vi.stubGlobal('AudioWorkletProcessor', class {
    constructor() {
      this.posted = [];
      this.port = { postMessage: (message) => this.posted.push(message) };
    }
  });
  vi.stubGlobal('registerProcessor', (name, made) => {
    Processor = made;
  });
  await import('../public/audio/analyser.worklet.js');
});

afterAll(() => vi.unstubAllGlobals());

// Enough music to move the levels: a bass note swelling and fading, and a high one.
const music = (t) => 0.3 * Math.sin(2 * Math.PI * 110 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 1.5 * t)) + 0.1 * Math.sin(2 * Math.PI * 2500 * t);
// The music with its sample a second in made `value`.
const spoilt = (value) => (t, i) => (i === RATE ? value : music(t));

// Every frame of levels a fresh analyser posts for `seconds` of `source(t, i)`, the same
// sound in both channels, and the input peak each message carried.
function analyse(source, seconds = 2) {
  globalThis.currentFrame = 0;
  const processor = new Processor();
  const frames = [];
  const peaks = [];
  for (let b = 0; b < Math.round((seconds * RATE) / BLOCK); b++) {
    const samples = new Float32Array(BLOCK);
    for (let n = 0; n < BLOCK; n++) samples[n] = source((globalThis.currentFrame + n) / RATE, globalThis.currentFrame + n);
    processor.process([[samples, samples]]);
    globalThis.currentFrame += BLOCK;
    for (const { positions, levels, peak } of processor.posted.splice(0)) {
      for (let f = 0; f < positions.length; f++) frames.push(levels.slice(f * WIDTH, (f + 1) * WIDTH));
      peaks.push(peak);
    }
  }
  return { frames, peaks };
}

const mean = (frame) => frame.reduce((sum, value) => sum + value, 0) / frame.length;

test('a block with a sample that is not a number is passed over, and the levels carry on', () => {
  const clean = analyse(music).frames;
  const frames = analyse(spoilt(NaN)).frames;
  expect(frames.length).toBe(clean.length);
  expect(frames.every((frame) => frame.every(Number.isFinite))).toBe(true);
  // Still moving with the music over the last half second...
  const recent = frames.slice(-120).map(mean);
  expect(Math.max(...recent) - Math.min(...recent)).toBeGreaterThan(0.05);
  // ...and reading as they would have without the bad sample.
  const last = frames.at(-1);
  const want = clean.at(-1);
  for (let i = 0; i < WIDTH; i++) expect(Math.abs(last[i] - want[i])).toBeLessThan(0.02);
});

test('a sample that is infinite or far past full scale is passed over as well', () => {
  const clean = analyse(music);
  // A quarter of a second after the bad sample.
  const after = 300;
  for (const value of [Infinity, -Infinity, 1e6, 3e38]) {
    const { frames, peaks } = analyse(spoilt(value));
    expect(frames.every((frame) => frame.every(Number.isFinite)), String(value)).toBe(true);
    expect(Math.abs(mean(frames[after]) - mean(clean.frames[after])), String(value)).toBeLessThan(0.02);
    expect(Math.max(...peaks), String(value)).toBeLessThan(1);
  }
  // A sample past full scale that sound can still reach counts, and the levels are soon back.
  const loud = analyse(spoilt(4));
  expect(Math.max(...loud.peaks)).toBeCloseTo(4, 5);
  expect(Math.abs(mean(loud.frames[after]) - mean(clean.frames[after]))).toBeLessThan(0.05);
});
