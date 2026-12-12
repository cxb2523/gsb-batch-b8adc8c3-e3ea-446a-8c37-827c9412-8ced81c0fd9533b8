import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CdgPlayer, PlayerLoadSupersededError } from './player.js';
import type {
  CdgLoader,
  LoadedTrack,
  LoaderOptions,
} from '@cxing/media-loader';

/**
 * Regression coverage for rapid track switching (lyrics/graphics tracks mixed
 * with pure video tracks). These tests exercise the real CdgPlayer runtime
 * with a controllable deferred loader so overlapping load results can be
 * resolved out of order — the exact race that produced A/V state mismatch,
 * stale lyric frames, stuck loading state, and leaked object URLs.
 */

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
};

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// Drain queued microtasks (async load/attach continuations); a macrotask flush
// is sufficient because the race continuations only chain microtasks.
const flushMicrotasks = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

type TrackKind = 'graphics' | 'audio-only' | 'video';

const createTrack = (id: string, kind: TrackKind): LoadedTrack => {
  if (kind === 'video') {
    return {
      trackId: id,
      sourceSummary: `${id}.mp4`,
      audioBuffer: new ArrayBuffer(8),
      mediaKind: 'video',
      mediaMimeType: 'video/mp4',
      audioMimeType: 'video/mp4',
      hasGraphics: false,
      cdgBytes: null,
      metadata: { title: `Video ${id}`, artist: 'Artist', album: 'Album' },
      warnings: [],
    };
  }

  return {
    trackId: id,
    sourceSummary: `${id}.zip`,
    audioBuffer: new ArrayBuffer(8),
    mediaKind: 'audio',
    mediaMimeType: 'audio/mpeg',
    audioMimeType: 'audio/mpeg',
    hasGraphics: kind === 'graphics',
    cdgBytes: kind === 'graphics' ? new Uint8Array(24) : null,
    metadata: { title: `Track ${id}`, artist: 'Artist', album: 'Album' },
    warnings: [],
  };
};

type MockContext = ReturnType<typeof createMockCtx>;
type AnyMock = ReturnType<typeof vi.fn>;

function createMockCtx() {
  const imageData = {
    data: new Uint8ClampedArray(300 * 216 * 4),
    width: 300,
    height: 216,
  } as unknown as ImageData;

  return {
    imageSmoothingEnabled: false,
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    createImageData: vi.fn(() => imageData),
    putImageData: vi.fn(),
  };
}

interface RaceHarness {
  canvas: HTMLCanvasElement;
  audio: HTMLAudioElement;
  video: HTMLVideoElement;
  ctx: MockContext;
  player: CdgPlayer;
  deferreds: Array<Deferred<LoadedTrack>>;
  loadOptions: Array<LoaderOptions | undefined>;
  createObjectUrlSpy: AnyMock;
  revokeObjectUrlSpy: AnyMock;
  videoLoadSpy: AnyMock;
}

const setupHarness = (): RaceHarness => {
  const ctx = createMockCtx();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D,
  );

  const canvas = document.createElement('canvas');
  const audio = document.createElement('audio');
  const video = document.createElement('video');

  vi.spyOn(audio, 'load').mockImplementation(() => {
    /* jsdom has no real media loader */
  });
  // Default: video load does not advance readyState, so a video attach waits
  // on metadata/canplay until the load is aborted or events are dispatched.
  const videoLoadSpy = vi.spyOn(video, 'load').mockImplementation(() => {
    /* parked */
  });
  vi.spyOn(video, 'canPlayType').mockReturnValue('probably');

  const deferreds: Array<Deferred<LoadedTrack>> = [];
  const loadOptions: Array<LoaderOptions | undefined> = [];

  const mockLoader: CdgLoader = {
    load: vi.fn(({ options }: { options?: LoaderOptions }) => {
      loadOptions.push(options);
      const deferred = createDeferred<LoadedTrack>();
      deferreds.push(deferred);
      return deferred.promise;
    }),
    probe: vi.fn(),
    cancel: vi.fn(),
    dispose: vi.fn(),
  } as unknown as CdgLoader;

  let urlSequence = 0;
  const createObjectUrlSpy = vi
    .spyOn(URL, 'createObjectURL')
    .mockImplementation(() => `blob:race-${(urlSequence += 1)}`);
  const revokeObjectUrlSpy = vi
    .spyOn(URL, 'revokeObjectURL')
    .mockImplementation(() => undefined);

  const player = new CdgPlayer({
    canvas,
    audio,
    video,
    loader: mockLoader,
    debug: false,
    renderMode: 'main-thread',
  });

  return {
    canvas,
    audio,
    video,
    ctx,
    player,
    deferreds,
    loadOptions,
    createObjectUrlSpy: createObjectUrlSpy as unknown as AnyMock,
    revokeObjectUrlSpy: revokeObjectUrlSpy as unknown as AnyMock,
    videoLoadSpy: videoLoadSpy as unknown as AnyMock,
  };
};

/** Makes the harness video element report enough data for attach to finish. */
const makeVideoReady = (harness: RaceHarness): void => {
  harness.videoLoadSpy.mockImplementation(() => {
    Object.defineProperty(harness.video, 'readyState', {
      configurable: true,
      value: HTMLMediaElement.HAVE_ENOUGH_DATA,
    });
    Object.defineProperty(harness.video, 'videoWidth', {
      configurable: true,
      value: 1280,
    });
    Object.defineProperty(harness.video, 'videoHeight', {
      configurable: true,
      value: 720,
    });
  });
};

const activeMediaOf = (player: CdgPlayer): HTMLMediaElement =>
  (player as unknown as { activeMedia: HTMLMediaElement }).activeMedia;

const engineMapOf = (player: CdgPlayer): Map<HTMLMediaElement, unknown> =>
  (
    player as unknown as {
      audioEnginesByMedia: Map<HTMLMediaElement, unknown>;
    }
  ).audioEnginesByMedia;

const settleOutcome = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ settled: 'fulfilled' as const, value }),
    (error: unknown) => ({ settled: 'rejected' as const, error }),
  );

describe('CdgPlayer rapid track switching', () => {
  let harness: RaceHarness | null = null;

  beforeEach(() => {
    harness = setupHarness();
  });

  afterEach(() => {
    harness?.player.dispose();
    harness = null;
    vi.restoreAllMocks();
  });

  it('discards an older load result that resolves after a newer switch', async () => {
    const h = harness as RaceHarness;
    makeVideoReady(h);

    // Track A is a lyric/graphics track whose loader is slow.
    const loadA = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    const outcomeA = settleOutcome(loadA);

    // Track B is a pure video track requested next.
    const loadB = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(2) },
    });

    // The superseded request carries an aborted loader signal.
    expect(h.loadOptions[0]?.signal?.aborted).toBe(true);

    // Slow A resolves first (out of order) — its result must be discarded.
    h.deferreds[0]?.resolve(createTrack('A-graphics', 'graphics'));
    await flushMicrotasks();

    // Newest B resolves and attaches.
    h.deferreds[1]?.resolve(createTrack('B-video', 'video'));
    const trackB = await loadB;
    await flushMicrotasks();

    const resultA = await outcomeA;
    expect(resultA.settled).toBe('rejected');
    if (resultA.settled === 'rejected') {
      expect(resultA.error).toBeInstanceOf(PlayerLoadSupersededError);
    }

    expect(trackB.trackId).toBe('B-video');
    expect(h.player.getState().status).toBe('ready');
    expect(h.player.getState().trackId).toBe('B-video');
    expect(activeMediaOf(h.player)).toBe(h.video);
    expect(h.video.src).toContain('blob:race-');
    // The old audio element was detached by the audio->video switch.
    expect(h.audio.src).toBe('');
    expect(h.player.getState().status).not.toBe('error');
  });

  it('releases the stale track object URL when a newer load takes over an attached element', async () => {
    const h = harness as RaceHarness;

    // A is a video track whose attach reaches the metadata wait (not ready).
    const loadA = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    const outcomeA = settleOutcome(loadA);

    h.deferreds[0]?.resolve(createTrack('A-video', 'video'));
    await flushMicrotasks();
    // A has committed blob:race-1 to the video element and is parked waiting
    // for video metadata/canplay.
    expect(h.video.src).toBe('blob:race-1');
    expect(h.revokeObjectUrlSpy).not.toHaveBeenCalledWith('blob:race-1');

    // Switch back to a lyric track B while A is still waiting.
    const loadB = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(2) },
    });

    // Aborting A's media wait unwinds its attach with a superseded error.
    await flushMicrotasks();

    h.deferreds[1]?.resolve(createTrack('B-graphics', 'graphics'));
    const trackB = await loadB;
    await flushMicrotasks();

    const resultA = await outcomeA;
    expect(resultA.settled).toBe('rejected');
    if (resultA.settled === 'rejected') {
      expect(resultA.error).toBeInstanceOf(PlayerLoadSupersededError);
    }

    expect(trackB.trackId).toBe('B-graphics');
    expect(h.player.getState().trackId).toBe('B-graphics');
    expect(activeMediaOf(h.player)).toBe(h.audio);
    expect(h.audio.src).toBe('blob:race-2');
    // B's commit revoked A's blob URL and detached the video source.
    expect(h.revokeObjectUrlSpy).toHaveBeenCalledWith('blob:race-1');
    expect(h.video.src).toBe('');
  });

  it('keeps only the last result in a rapid reverse-resolution burst', async () => {
    const h = harness as RaceHarness;

    const loads = Array.from({ length: 5 }, (_, index) =>
      h.player.load({
        input: {
          kind: 'arrayBuffer',
          arrayBuffer: new ArrayBuffer(index + 1),
        },
      }),
    );
    const outcomes = loads.map(settleOutcome);

    // Resolve from newest to oldest — the newest must win regardless of order.
    for (let index = 4; index >= 0; index -= 1) {
      h.deferreds[index]?.resolve(createTrack(`track-${index}`, 'graphics'));
      await flushMicrotasks();
    }

    const results = await Promise.all(outcomes);
    await flushMicrotasks();

    expect(h.player.getState().trackId).toBe('track-4');
    expect(h.player.getState().status).toBe('ready');
    expect(activeMediaOf(h.player)).toBe(h.audio);
    // Only the winning load attached media and created an object URL.
    expect(h.createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(h.audio.src).toBe('blob:race-1');

    const fulfilled = results.filter(
      (result) => result.settled === 'fulfilled',
    );
    expect(fulfilled).toHaveLength(1);
    const winner = fulfilled[0];
    expect(winner?.settled === 'fulfilled' && winner.value.trackId).toBe(
      'track-4',
    );
  });

  it('re-applies volume, tempo and key preferences after audio<->video switches', async () => {
    const h = harness as RaceHarness;
    makeVideoReady(h);

    h.player.setVolume({ value: 0.42 });
    h.player.setTempo({ value: 1.25 });
    h.player.setPitchSemitones({ value: 7 });

    const loadVideo = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    h.deferreds[0]?.resolve(createTrack('pref-video', 'video'));
    await loadVideo;

    expect(h.video.volume).toBeCloseTo(0.42, 2);
    expect(h.video.playbackRate).toBeCloseTo(1.25, 2);
    expect(h.player.getState().pitchSemitones).toBe(7);

    const loadAudio = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(2) },
    });
    h.deferreds[1]?.resolve(createTrack('pref-audio', 'graphics'));
    await loadAudio;

    expect(h.audio.volume).toBeCloseTo(0.42, 2);
    expect(h.audio.playbackRate).toBeCloseTo(1.25, 2);
    expect(h.player.getState().volume).toBe(0.42);
    expect(h.player.getState().playbackRate).toBe(1.25);
  });

  it('clears the canvas surface synchronously when a load starts', async () => {
    const h = harness as RaceHarness;
    h.ctx.clearRect.mockClear();

    const load = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });

    // load() performs the synchronous clear before its first await.
    expect(h.ctx.clearRect).toHaveBeenCalledWith(0, 0, 300, 216);

    h.deferreds[0]?.resolve(createTrack('clear-me', 'audio-only'));
    await load;
  });

  it('seeks the graphics timeline to an absolute position and renders while paused', async () => {
    const h = harness as RaceHarness;

    const load = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    h.deferreds[0]?.resolve(createTrack('seek-graphics', 'graphics'));
    await load;

    Object.defineProperty(h.audio, 'duration', {
      configurable: true,
      value: 120,
    });

    const cdgPlayer = (
      h.player as unknown as {
        cdgPlayer: { seekToTime: (args: { ms: number }) => void };
      }
    ).cdgPlayer;
    const seekToTimeSpy = vi.spyOn(cdgPlayer, 'seekToTime');

    h.player.pause();
    h.player.seek({ percentage: 50 });

    expect(h.audio.currentTime).toBe(60);
    expect(seekToTimeSpy).toHaveBeenCalledWith({ ms: 60_000 });
    expect(h.player.getState().currentTimeMs).toBe(60_000);
  });

  it('starts playback after a rapid switch and reports playing consistently', async () => {
    const h = harness as RaceHarness;
    const playSpy = vi.spyOn(h.audio, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi
      .spyOn(h.audio, 'pause')
      .mockImplementation(() => undefined);

    const loadA = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    const loadB = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(2) },
    });
    h.deferreds[0]?.resolve(createTrack('burst-a', 'graphics'));
    h.deferreds[1]?.resolve(createTrack('burst-b', 'graphics'));
    await Promise.allSettled([loadA, loadB]);
    await flushMicrotasks();

    // Latest load won; the stale one rejected superseded.
    expect(h.player.getState().trackId).toBe('burst-b');

    await h.player.play();
    expect(playSpy).toHaveBeenCalled();
    expect(h.player.getState().status).toBe('playing');

    h.player.pause();
    expect(pauseSpy).toHaveBeenCalled();
    expect(h.player.getState().status).toBe('paused');
  });
});

describe('CdgPlayer repeated switching resource accounting', () => {
  it('revokes object URLs and keeps media engines bounded across 24 mixed switches', async () => {
    const ctx = createMockCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ctx as unknown as CanvasRenderingContext2D,
    );

    const canvas = document.createElement('canvas');
    const audio = document.createElement('audio');
    const video = document.createElement('video');
    vi.spyOn(audio, 'load').mockImplementation(() => undefined);
    vi.spyOn(video, 'load').mockImplementation(() => {
      Object.defineProperty(video, 'readyState', {
        configurable: true,
        value: HTMLMediaElement.HAVE_ENOUGH_DATA,
      });
      Object.defineProperty(video, 'videoWidth', {
        configurable: true,
        value: 1280,
      });
      Object.defineProperty(video, 'videoHeight', {
        configurable: true,
        value: 720,
      });
    });
    vi.spyOn(video, 'canPlayType').mockReturnValue('probably');

    let urlSequence = 0;
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:loop-${(urlSequence += 1)}`);
    const revokeUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    const kinds: TrackKind[] = [
      'graphics',
      'video',
      'graphics',
      'audio-only',
      'video',
      'graphics',
    ];
    let loadIndex = 0;

    const loader: CdgLoader = {
      load: vi.fn(async () => {
        const index = loadIndex;
        loadIndex += 1;
        return createTrack(
          `loop-${index + 1}`,
          kinds[index % kinds.length] as TrackKind,
        );
      }),
      probe: vi.fn(),
      cancel: vi.fn(),
      dispose: vi.fn(),
    } as unknown as CdgLoader;

    const player = new CdgPlayer({
      canvas,
      audio,
      video,
      loader,
      renderMode: 'main-thread',
    });

    const SWITCHES = 24;
    for (let index = 0; index < SWITCHES; index += 1) {
      await player.load({
        input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(index + 1) },
      });
    }

    expect(player.getState().trackId).toBe(`loop-${SWITCHES}`);
    expect(createUrlSpy).toHaveBeenCalledTimes(SWITCHES);
    // Each attach revokes the previous URL; the final URL is revoked by dispose.
    expect(revokeUrlSpy).toHaveBeenCalledTimes(SWITCHES - 1);
    // Audio + video are the only media elements; their engines are cached.
    expect(engineMapOf(player).size).toBe(2);

    player.dispose();
    expect(revokeUrlSpy).toHaveBeenCalledTimes(SWITCHES);
    expect(engineMapOf(player).size).toBe(0);

    vi.restoreAllMocks();
  });
});
