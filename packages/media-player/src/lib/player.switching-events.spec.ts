import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CdgPlayer } from './player.js';
import type { CdgLoader, LoadedTrack } from '@cxing/media-loader';

/**
 * Extra boundary coverage for the switching hardening:
 *  - media events emitted by the previous resource on a reused element must not
 *    clobber the `loading` phase of the newest load;
 *  - after a switch settles, genuine media events are still honored;
 *  - resuming from pause re-anchors the CDG clock to the media current time so
 *    the lyric picture and progress bar stay aligned.
 */

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const flushMicrotasks = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const createGraphicsTrack = (id: string): LoadedTrack => ({
  trackId: id,
  sourceSummary: `${id}.zip`,
  audioBuffer: new ArrayBuffer(8),
  mediaKind: 'audio',
  mediaMimeType: 'audio/mpeg',
  audioMimeType: 'audio/mpeg',
  hasGraphics: true,
  cdgBytes: new Uint8Array(24),
  metadata: { title: id, artist: 'Artist', album: 'Album' },
  warnings: [],
});

type MockCtx = ReturnType<typeof createMockCtx>;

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

interface Harness {
  ctx: MockCtx;
  audio: HTMLAudioElement;
  player: CdgPlayer;
  deferreds: Array<Deferred<LoadedTrack>>;
}

const setupHarness = (): Harness => {
  const ctx = createMockCtx();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(URL, 'createObjectURL').mockImplementation(
    () => `blob:event-${Math.random().toString(36).slice(2)}`,
  );
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

  const canvas = document.createElement('canvas');
  const audio = document.createElement('audio');
  vi.spyOn(audio, 'load').mockImplementation(() => undefined);

  const deferreds: Array<Deferred<LoadedTrack>> = [];
  const mockLoader: CdgLoader = {
    load: vi.fn(() => {
      const deferred = createDeferred<LoadedTrack>();
      deferreds.push(deferred);
      return deferred.promise;
    }),
    probe: vi.fn(),
    cancel: vi.fn(),
    dispose: vi.fn(),
  } as unknown as CdgLoader;

  const player = new CdgPlayer({
    canvas,
    audio,
    loader: mockLoader,
    debug: false,
    renderMode: 'main-thread',
  });

  return { ctx, audio, player, deferreds };
};

describe('CdgPlayer media event phase guards', () => {
  let harness: Harness | null = null;

  beforeEach(() => {
    harness = setupHarness();
  });

  afterEach(() => {
    harness?.player.dispose();
    harness = null;
    vi.restoreAllMocks();
  });

  it('ignores stale media events while the newest load is loading', async () => {
    const h = harness as Harness;

    const loadA = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    h.deferreds[0]?.resolve(createGraphicsTrack('track-a'));
    await loadA;

    Object.defineProperty(h.audio, 'duration', {
      configurable: true,
      value: 100,
    });
    h.audio.currentTime = 30;

    // Start a second switch and leave its loader unresolved.
    const loadB = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(2) },
    });
    expect(h.player.getState().status).toBe('loading');
    expect(h.player.getState().trackId).toBeNull();

    // Events that may still be queued from the previous resource on the
    // reused audio element must not move the player out of `loading`.
    h.audio.dispatchEvent(new Event('pause'));
    h.audio.dispatchEvent(new Event('play'));
    h.audio.dispatchEvent(new Event('timeupdate'));
    h.audio.dispatchEvent(new Event('ended'));

    expect(h.player.getState().status).toBe('loading');
    expect(h.player.getState().currentTimeMs).toBe(0);

    // The newest load settles and owns the runtime again.
    h.deferreds[1]?.resolve(createGraphicsTrack('track-b'));
    await loadB;
    await flushMicrotasks();

    expect(h.player.getState().status).toBe('ready');
    expect(h.player.getState().trackId).toBe('track-b');

    // Genuine events after the switch completes are honored.
    h.audio.dispatchEvent(new Event('pause'));
    expect(h.player.getState().status).toBe('paused');
  });

  it('re-anchors the CDG clock to media time when resuming playback', async () => {
    const h = harness as Harness;

    const load = h.player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    h.deferreds[0]?.resolve(createGraphicsTrack('resume-track'));
    await load;

    Object.defineProperty(h.audio, 'duration', {
      configurable: true,
      value: 120,
    });
    h.audio.currentTime = 42.5;

    const playSpy = vi.spyOn(h.audio, 'play').mockResolvedValue(undefined);
    const cdgPlayer = (
      h.player as unknown as {
        cdgPlayer: { sync: (...args: unknown[]) => void };
      }
    ).cdgPlayer;
    const syncSpy = vi.spyOn(cdgPlayer, 'sync');

    await h.player.play();

    expect(playSpy).toHaveBeenCalledOnce();
    expect(syncSpy).toHaveBeenCalledWith({ ms: 42_500 });
    expect(h.player.getState().status).toBe('playing');

    h.player.pause();
    expect(h.player.getState().status).toBe('paused');
  });
});
