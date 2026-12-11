import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createRecorder, frameAt, pickFormat, takeName } from '../src/record.js';
import { keepTake } from '../desktop/takes.js';
import { fitTo, fovFor, tallBy } from '../src/scene/view-math.js';

test('takeName: the sound, the look and the time, in letters and numbers only', () => {
  const when = new Date(2026, 10, 29, 9, 5, 7);
  expect(takeName('Some Song (sped up).mp3', 'hallway-neon-nord', when)).toBe('some-song-sped-up_hallway-neon-nord_20261129-090507');
  expect(takeName('../../etc', '', when)).toBe('etc_look_20261129-090507');
  expect(takeName('...', '', when)).toBe('sound_look_20261129-090507');
});

test('tallBy: no change at a landscape size, standing back on a tall one', () => {
  expect(tallBy(null)).toBe(1);
  expect(tallBy({ width: 1920, height: 1080 })).toBe(1);
  const tall = tallBy({ width: 1080, height: 1920 });
  expect(tall).toBeGreaterThan(1.5);
  expect(tall).toBeLessThan(16 / 10 / (1080 / 1920));
});

test('fitTo: a shape that fills the picture keeps its area and takes a tall picture\'s proportions', () => {
  expect(fitTo(null)).toEqual({ wide: 1, tall: 1 });
  expect(fitTo({ width: 1920, height: 1080 })).toEqual({ wide: 1, tall: 1 });
  expect(fitTo({ width: 2560, height: 1080 })).toEqual({ wide: 1, tall: 1 });
  const { wide, tall } = fitTo({ width: 1080, height: 1920 });
  expect(wide * tall).toBeCloseTo(1);
  // A 16 by 9 passage becomes a 9 by 16 one.
  expect(16 * wide).toBeCloseTo(9);
  expect(9 * tall).toBeCloseTo(16);
});

test('fovFor: the lens that shows that much more of the height from the same place', () => {
  expect(fovFor(30, 1)).toBeCloseTo(30);
  const wider = fovFor(30, 16 / 9);
  expect(Math.tan((wider * Math.PI) / 360)).toBeCloseTo(Math.tan((30 * Math.PI) / 360) * (16 / 9));
  expect(fovFor(75, 16 / 9)).toBeLessThan(180);
});

// ---- the recorder, with the encoding library stood in for ----

function fakeMedia({ avc = true, aac = true } = {}) {
  const made = { outputs: [], frames: [], sounds: [] };
  class Output {
    constructor({ format, target }) {
      this.format = format;
      this.target = target;
      this.state = 'new';
      made.outputs.push(this);
    }
    addVideoTrack(source, meta) {
      this.video = { source, meta };
    }
    addAudioTrack(source) {
      this.audio = source;
    }
    async start() {
      this.state = 'started';
    }
    async finalize() {
      this.state = 'finalized';
      this.target.buffer = new Uint8Array([1, 2, 3]).buffer;
    }
    async cancel() {
      this.state = 'canceled';
    }
  }
  return {
    made,
    Output,
    BufferTarget: class { buffer = null; },
    Mp4OutputFormat: class { constructor(options) { this.kind = 'mp4'; this.options = options; } },
    WebMOutputFormat: class { constructor() { this.kind = 'webm'; } },
    VideoSample: class {
      constructor(frame) { this.timestamp = frame.timestamp / 1e6; this.duration = frame.duration / 1e6; }
      close() { this.closed = true; }
    },
    VideoSampleSource: class {
      constructor(config) { this.config = config; }
      add(sample) { made.frames.push([sample.timestamp, sample.duration, sample]); return Promise.resolve(); }
    },
    AudioBufferSource: class {
      constructor(config) { this.config = config; }
      async add(buffer) { made.sounds.push(buffer); }
    },
    canEncodeVideo: async (codec) => (codec === 'avc' ? avc : true),
    canEncodeAudio: async (codec) => (codec === 'aac' ? aac : true),
  };
}

function rig({ lag = 0.05, media = fakeMedia() } = {}) {
  const states = [];
  const saved = [];
  let now = 100;
  const recorder = createRecorder({
    canvas: { width: 1080, height: 1920 },
    lag: () => lag,
    describe: () => ({ look: 'flat-solid-nord', text: 'the look' }),
    save: async (take) => {
      saved.push(take);
      return `/videos/${take.name}.${take.ending}`;
    },
    onState: (state, detail) => states.push(detail ? `${state} ${detail}` : state),
    media,
    decode: async (file) => ({ sound: file }),
    clock: () => now,
  });
  return { recorder, states, saved, media, at: (t) => { now = t; }, now: () => now };
}

const settle = () => vi.runAllTimersAsync();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('VideoEncoder', class {});
  vi.stubGlobal('VideoFrame', class {
    constructor(canvas, { timestamp, duration }) { this.timestamp = timestamp; this.duration = duration; }
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('frameAt: a moment to its frame, never before the first', () => {
  expect(frameAt(0, 60)).toBe(0);
  expect(frameAt(1, 60)).toBe(60);
  expect(frameAt(0.0249, 60)).toBe(1);
  expect(frameAt(-0.5, 60)).toBe(0);
});

test('pickFormat: mp4 with its index at the front where H.264 and AAC encode, else WebM', async () => {
  const mp4 = await pickFormat(fakeMedia(), { width: 1080, height: 1920, fps: 60, bitrate: 1 });
  expect(mp4.ending).toBe('mp4');
  expect(mp4.format().options).toEqual({ fastStart: 'in-memory' });
  expect((await pickFormat(fakeMedia({ aac: false }), { width: 1, height: 1 })).ending).toBe('webm');
});

test('recorder: nothing is recorded until it is armed and a file sets off', async () => {
  const { recorder, states, media } = rig();
  expect(recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' })).toBe(false);
  await recorder.arm();
  expect(recorder.state).toBe('armed');
  recorder.frame(200);
  // Arming warms the encoder up with a few frames of its own, thrown away, and makes the
  // take's output ready ahead of its file.
  expect(media.made.outputs.map((o) => o.state)).toEqual(['finalized', 'started']);
  recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' });
  expect(states).toEqual(['armed', 'recording']);
  expect(media.made.outputs).toHaveLength(2);
  expect(media.made.outputs[1].video.meta).toEqual({ frameRate: 60 });
});

test('recorder: frames go in on a steady timeline from the first one shown', async () => {
  const { recorder, media, at } = rig({ lag: 0.05 });
  await recorder.arm();
  media.made.frames.length = 0;
  recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' });
  await settle();
  // Before the file's first moment is shown, nothing goes in.
  recorder.frame(100.03);
  // Each frame lands where its time falls, and one drawn twice into the same place goes
  // in once.
  recorder.frame(100.05);
  recorder.frame(100.05 + 1 / 60);
  recorder.frame(100.05 + 1 / 60 + 0.001);
  recorder.frame(100.05 + 0.5);
  at(0);
  expect(media.made.frames.map(([t]) => Math.round(t * 60))).toEqual([0, 1, 30]);
  expect(media.made.frames.every(([, d]) => Math.abs(d - 1 / 60) < 1e-6)).toBe(true);
  await settle();
  // Each copy is let go once the encoder has it.
  expect(media.made.frames.every(([, , sample]) => sample.closed)).toBe(true);
});

test('recorder: a first frame that comes late still starts the take at the file’s start', async () => {
  const { recorder, media } = rig({ lag: 0.05 });
  await recorder.arm();
  media.made.frames.length = 0;
  recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' });
  await settle();
  recorder.frame(100.05 + 0.2);
  recorder.frame(100.05 + 0.2 + 1 / 60);
  const [[first, firstFor], [second]] = media.made.frames;
  expect(first).toBe(0);
  expect(Math.round(firstFor * 60)).toBe(13);
  expect(Math.round(second * 60)).toBe(13);
});

test('recorder: the end of the file ends the take, saved with the file’s own sound', async () => {
  const { recorder, states, saved, media } = rig({ lag: 0.05 });
  await recorder.arm();
  recorder.heard({ event: 'start', name: 'Song.mp3', file: 'song-file' });
  await settle();
  recorder.frame(100.05);
  expect(recorder.heard({ event: 'end', name: 'Song.mp3' })).toBe(true);
  // The take runs on for the lag, while the last moment is still on its way to the screen.
  expect(recorder.state).toBe('recording');
  await settle();
  expect(media.made.sounds).toEqual([{ sound: 'song-file' }]);
  expect(media.made.outputs[1].state).toBe('finalized');
  expect(saved).toHaveLength(1);
  expect(saved[0].name).toMatch(/^song_flat-solid-nord_\d{8}-\d{6}$/);
  expect(saved[0].ending).toBe('mp4');
  expect(saved[0].blob.type).toBe('video/mp4');
  expect(saved[0].text).toBe('the look');
  expect(states.slice(-2)).toEqual(['saving', expect.stringMatching(/^saved \/videos\/song_/)]);
});

test('recorder: cancel disarms, and throws a take under way away unsaved', async () => {
  const { recorder, saved, states, media } = rig();
  await recorder.arm();
  recorder.cancel();
  expect(recorder.state).toBe('off');
  await recorder.arm();
  recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' });
  await settle();
  recorder.cancel();
  await settle();
  expect(saved).toHaveLength(0);
  expect(media.made.outputs.at(-1).state).toBe('canceled');
  expect(states.at(-1)).toBe('off');
});

test('recorder: a file set off again from its start begins the take over', async () => {
  const { recorder, media } = rig();
  await recorder.arm();
  recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' });
  await settle();
  recorder.heard({ event: 'start', name: 'a.mp3', file: 'a' });
  await settle();
  expect(media.made.outputs.slice(1).map((o) => o.state)).toEqual(['canceled', 'started']);
  expect(recorder.state).toBe('recording');
});

test('recorder: a browser that cannot encode video says so and stays off', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const { recorder, states } = rig();
  await recorder.arm();
  expect(recorder.state).toBe('failed');
  expect(states).toEqual(['failed this browser cannot encode video']);
});

// ---- keeping a take on the desktop ----

let folder = null;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = null;
});

test('keepTake: writes the video and the look beside it', async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'pulsr-takes-'));
  const into = path.join(folder, 'pulsr');
  const result = await keepTake(into, { bytes: new Uint8Array([1, 2, 3]).buffer, name: 'song_look_20261129-090507', ending: 'mp4', text: 'look' });
  expect(result).toEqual({ ok: true, path: path.join(into, 'song_look_20261129-090507.mp4') });
  expect([...(await readFile(result.path))]).toEqual([1, 2, 3]);
  expect(await readFile(path.join(into, 'song_look_20261129-090507.txt'), 'utf8')).toBe('look');
});

test('keepTake: refuses a name that leads elsewhere, an odd ending or nothing to keep', async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'pulsr-takes-'));
  const bytes = new Uint8Array([1]).buffer;
  expect((await keepTake(folder, { bytes, name: '../out', ending: 'mp4' })).ok).toBe(false);
  expect((await keepTake(folder, { bytes, name: 'a', ending: 'exe' })).ok).toBe(false);
  expect((await keepTake(folder, { bytes: new ArrayBuffer(0), name: 'a', ending: 'mp4' })).ok).toBe(false);
  expect((await keepTake(folder, null)).ok).toBe(false);
});
