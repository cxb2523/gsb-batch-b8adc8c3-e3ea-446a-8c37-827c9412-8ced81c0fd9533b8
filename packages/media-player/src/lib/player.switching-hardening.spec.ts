import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CdgPlayer } from './player.js';
import type { CdgLoader, LoadedTrack } from '@cxing/media-loader';

/**
 * Boundary regression for A6: a play request that is still settling when the
 * user switches tracks must not publish `playing` (or start the CDG loop) for
 * the new load. The newest load's `loading -> ready` transitions remain the
 * single source of truth, so the play/pause button never sticks on a stale
 * state.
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

describe('CdgPlayer play/switch boundary', () => {
  let player: CdgPlayer | null = null;

  beforeEach(() => {
    const imageData = {
      data: new Uint8ClampedArray(300 * 216 * 4),
      width: 300,
      height: 216,
    } as unknown as ImageData;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          imageSmoothingEnabled: false,
          clearRect: vi.fn(),
          drawImage: vi.fn(),
          createImageData: vi.fn(() => imageData),
          putImageData: vi.fn(),
        }) as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(URL, 'createObjectURL').mockImplementation(
      () => 'blob:hardening-track',
    );
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });

  afterEach(() => {
    player?.dispose();
    player = null;
    vi.restoreAllMocks();
  });

  it('suppresses the stale playing tail of a play request crossing a switch', async () => {
    const canvas = document.createElement('canvas');
    const audio = document.createElement('audio');
    const video = document.createElement('video');

    vi.spyOn(audio, 'load').mockImplementation(() => undefined);
    vi.spyOn(audio, 'pause').mockImplementation(() => undefined);
    vi.spyOn(video, 'load').mockImplementation(() => undefined);
    vi.spyOn(video, 'canPlayType').mockReturnValue('probably');

    // The first play() is parked on the media element's play promise.
    const mediaPlayDeferred = createDeferred<void>();
    const audioPlaySpy = vi
      .spyOn(audio, 'play')
      .mockReturnValue(mediaPlayDeferred.promise);

    const loadDeferred = createDeferred<LoadedTrack>();
    const mockLoader = {
      load: vi.fn(() => loadDeferred.promise),
      probe: vi.fn(),
      cancel: vi.fn(),
      dispose: vi.fn(),
    } as unknown as CdgLoader;

    player = new CdgPlayer({
      canvas,
      audio,
      video,
      loader: mockLoader,
      debug: false,
      renderMode: 'main-thread',
    });

    const cdgPlayerInstance = (
      player as unknown as { cdgPlayer: { play: (...args: unknown[]) => void } }
    ).cdgPlayer;
    const cdgPlaySpy = vi.spyOn(cdgPlayerInstance, 'play');

    // User clicks play while the engine/audio start is still pending.
    const stalePlay = player.play();
    expect(audioPlaySpy).toHaveBeenCalledOnce();

    // A track switch starts immediately: generation bumps synchronously and
    // the player publishes `loading` with a reset timeline.
    const newLoad = player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });
    expect(player.getState().status).toBe('loading');
    expect(player.getState().trackId).toBeNull();

    // The old play request finally resolves after the switch.
    mediaPlayDeferred.resolve(undefined);
    await stalePlay;
    await flushMicrotasks();

    // Its tail must not publish playing or kick off the new CDG loop.
    expect(player.getState().status).toBe('loading');
    expect(cdgPlaySpy).not.toHaveBeenCalled();

    // The newest load completes and reaches the playable ready state.
    loadDeferred.resolve(createGraphicsTrack('new-track'));
    await newLoad;
    await flushMicrotasks();

    expect(player.getState().status).toBe('ready');
    expect(player.getState().trackId).toBe('new-track');

    // A fresh play after the switch starts audio + graphics and reports playing.
    audioPlaySpy.mockResolvedValue(undefined);
    await player.play();
    expect(audioPlaySpy).toHaveBeenCalledTimes(2);
    expect(cdgPlaySpy).toHaveBeenCalledOnce();
    expect(player.getState().status).toBe('playing');

    player.pause();
    expect(player.getState().status).toBe('paused');
  });

  it('re-applies volume/tempo/key preferences onto a freshly activated video element', async () => {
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

    const mockLoader = {
      load: vi.fn(async () => ({
        trackId: 'video-after-prefs',
        sourceSummary: 'movie.mp4',
        audioBuffer: new ArrayBuffer(8),
        mediaKind: 'video' as const,
        mediaMimeType: 'video/mp4',
        audioMimeType: 'video/mp4',
        hasGraphics: false,
        cdgBytes: null,
        metadata: { title: 'Movie', artist: 'A', album: 'B' },
        warnings: [],
      })),
      probe: vi.fn(),
      cancel: vi.fn(),
      dispose: vi.fn(),
    } as unknown as CdgLoader;

    player = new CdgPlayer({
      canvas,
      audio,
      video,
      loader: mockLoader,
      debug: false,
      renderMode: 'main-thread',
    });

    player.setVolume({ value: 0.33 });
    player.setTempo({ value: 1.4 });
    player.setPitchSemitones({ value: 5 });

    await player.load({
      input: { kind: 'arrayBuffer', arrayBuffer: new ArrayBuffer(1) },
    });

    // Preferences follow the track onto the freshly activated video element.
    expect(video.volume).toBeCloseTo(0.33, 2);
    expect(video.playbackRate).toBeCloseTo(1.4, 2);
    expect(player.getState().pitchSemitones).toBe(5);
    expect(player.getState().status).toBe('ready');
  });
});
