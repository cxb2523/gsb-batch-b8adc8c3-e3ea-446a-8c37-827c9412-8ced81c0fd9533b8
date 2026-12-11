import { afterEach, expect, test, vi } from 'vitest';
import { startTestSignal } from '../src/audio/test-signal.js';

const SIXTEENTH = 60 / 122 / 4;

// The loop on stand-ins for the audio nodes it is made of, each start noted with the time
// it was asked for and the context's time then, and its timer driven by hand.
function looping() {
  const context = { currentTime: 0, sampleRate: 48000, createBuffer: () => ({ getChannelData: () => new Float32Array(48000) }) };
  const starts = [];
  const param = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class Node {
    constructor() {
      this.gain = param();
      this.frequency = param();
    }
    connect(next) {
      return next;
    }
    start(at) {
      starts.push({ at, now: context.currentTime });
    }
    stop() {}
  }
  for (const name of ['OscillatorNode', 'GainNode', 'AudioBufferSourceNode', 'BiquadFilterNode']) vi.stubGlobal(name, Node);
  let timer = null;
  vi.spyOn(globalThis, 'setInterval').mockImplementation((fn) => {
    timer = fn;
    return 1;
  });
  vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => {});
  startTestSignal(context, new Node());
  return { context, starts, tick: () => timer() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Every start lands on the loop's grid of sixteenths, which begins 0.1 s in.
const onGrid = ({ at }) => Math.abs((at - 0.1) / SIXTEENTH - Math.round((at - 0.1) / SIXTEENTH)) < 1e-6;

test('the loop is scheduled a little ahead of the clock, on its grid', () => {
  const { context, starts, tick } = looping();
  for (let i = 0; i < 100; i++) {
    context.currentTime += 0.05;
    tick();
  }
  // Five seconds of the loop: at least a start for every sixteenth.
  expect(starts.length).toBeGreaterThan(5 / SIXTEENTH);
  expect(starts.every(({ at, now }) => at >= now)).toBe(true);
  expect(starts.every(onGrid)).toBe(true);
});

test('time that went by with the timer held back is skipped, not played all at once', () => {
  const { context, starts, tick } = looping();
  context.currentTime = 0.05;
  tick();
  starts.length = 0;
  // A minute out of sight with the timer held back, then one tick.
  context.currentTime += 60;
  tick();
  // About a quarter of a second of the loop, none of it more than a step late...
  expect(starts.length).toBeGreaterThan(0);
  expect(starts.length).toBeLessThan(30);
  expect(starts.every(({ at, now }) => at > now - SIXTEENTH)).toBe(true);
  // ...and still on the beat.
  expect(starts.every(onGrid)).toBe(true);
});
