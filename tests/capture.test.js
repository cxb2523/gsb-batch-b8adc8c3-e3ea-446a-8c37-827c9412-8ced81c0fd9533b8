import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createCapture } from '../src/audio/capture.js';

// Stand-ins for the browser's media and audio objects, enough for an input to open.
const node = () => ({
  feeds: [],
  connect(next) {
    this.feeds.push(next);
    return next;
  },
  disconnect(from) {
    this.feeds = from ? this.feeds.filter((one) => one !== from) : [];
  },
});
function track(label) {
  return {
    kind: 'audio',
    label,
    readyState: 'live',
    stopped: false,
    getSettings: () => ({ deviceId: label }),
    addEventListener() {},
    stop() {
      this.stopped = true;
      this.readyState = 'ended';
    },
  };
}
const streamOf = (...tracks) => ({
  getTracks: () => tracks,
  getAudioTracks: () => tracks.filter((one) => one.kind === 'audio'),
  getVideoTracks: () => tracks.filter((one) => one.kind === 'video'),
});

// Each request for an input waits here until the test answers it. `analysers` are the
// analyser nodes made, in order, and `sources` the nodes that bring an input in.
let asks;
let analysers;
let sources;
beforeEach(() => {
  asks = [];
  analysers = [];
  sources = [];
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: () => new Promise((resolve, reject) => asks.push({ resolve, reject })) },
  });
  vi.stubGlobal('AudioContext', class {
    constructor() {
      this.state = 'running';
      this.sampleRate = 48000;
      this.destination = node();
      this.audioWorklet = { addModule: async () => {} };
    }
    createMediaStreamSource() {
      sources.push(node());
      return sources.at(-1);
    }
    resume() {
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
  });
  vi.stubGlobal('AudioWorkletNode', class {
    constructor() {
      Object.assign(this, node(), { port: {} });
      analysers.push(this);
    }
  });
  vi.stubGlobal('GainNode', class {
    constructor() {
      Object.assign(this, node(), { gain: { value: 0 } });
    }
  });
  vi.stubGlobal('MediaStream', class {});
});
afterEach(() => vi.unstubAllGlobals());

// A capture listening through the input called `label`.
async function listening(label, hooks = {}) {
  const capture = createCapture({ onFrames() {}, onEnded() {}, log() {}, ...hooks });
  const opening = capture.microphone();
  asks.shift().resolve(streamOf(track(label)));
  expect((await opening).ok).toBe(true);
  return capture;
}

test('a switch with nothing in its way moves to the new input, and a refused one changes nothing', async () => {
  const capture = await listening('Built-in Microphone');
  const old = capture.stream.getTracks()[0];
  const refused = capture.switchInput('other');
  asks.shift().reject(new DOMException('Permission denied', 'NotAllowedError'));
  expect(await refused).toMatchObject({ ok: false, why: 'cancelled' });
  expect(old.stopped).toBe(false);
  expect(capture.label).toBe('Built-in Microphone');

  const switching = capture.switchInput('monitor');
  const next = track('Monitor of Speakers');
  asks.shift().resolve(streamOf(next));
  expect((await switching).ok).toBe(true);
  expect(old.stopped).toBe(true);
  expect(next.stopped).toBe(false);
  expect(capture.label).toBe('Monitor of Speakers');
});

test('an input granted after a stop is let go, and nothing starts again', async () => {
  const capture = await listening('Built-in Microphone');
  const switching = capture.switchInput('monitor');
  capture.stop();
  const late = track('Monitor of Speakers');
  asks.shift().resolve(streamOf(late));
  expect(await switching).toEqual({ ok: false, why: 'cancelled' });
  expect(late.stopped).toBe(true);
  expect(capture.kind).toBe('none');
  expect(capture.stream).toBe(null);
});

test('of two switches the later one is carried out, whichever the browser answers first', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const capture = await listening('Built-in Microphone');
    const first = capture.switchInput('a');
    const second = capture.switchInput('b');
    const granted = [track('Input A'), track('Input B')];
    const answers = asks.splice(0);
    for (const i of order) answers[i].resolve(streamOf(granted[i]));
    const results = await Promise.all([first, second]);
    expect(results.map((result) => result.ok), String(order)).toEqual([false, true]);
    expect(granted[0].stopped).toBe(true);
    expect(granted[1].stopped).toBe(false);
    expect(capture.label).toBe('Input B');
  }
});

test('an analyser that stops is replaced, and the input goes on into the new one', async () => {
  const frames = [];
  const capture = await listening('Built-in Microphone', { onFrames: (data) => frames.push(data) });
  const [first] = analysers;
  first.onprocessorerror();
  expect(analysers).toHaveLength(2);
  expect(sources[0].feeds).toEqual([analysers[1]]);
  expect(capture.kind).toBe('microphone');

  // The one replaced is no longer heard; the new one is.
  expect(first.port.onmessage).toBeNull();
  analysers[1].port.onmessage({ data: { positions: [0], peak: 0.5, onset: null } });
  expect(frames).toHaveLength(1);
  // Its end, told a second time, starts nothing more.
  first.onprocessorerror();
  expect(analysers).toHaveLength(2);
});

test('an analyser that keeps stopping ends the sound and says so, with a fresh one left for the next start', async () => {
  const ended = [];
  const capture = await listening('Built-in Microphone', { onEnded: (notice) => ended.push(notice) });
  const input = capture.stream.getTracks()[0];
  for (let i = 0; i < 4; i++) analysers.at(-1).onprocessorerror();
  expect(ended).toHaveLength(1);
  expect(ended[0]).toMatch(/kept stopping/);
  expect(capture.kind).toBe('none');
  expect(input.stopped).toBe(true);

  const again = capture.microphone();
  asks.shift().resolve(streamOf(track('Built-in Microphone')));
  expect((await again).ok).toBe(true);
  expect(sources.at(-1).feeds).toEqual([analysers.at(-1)]);
});
