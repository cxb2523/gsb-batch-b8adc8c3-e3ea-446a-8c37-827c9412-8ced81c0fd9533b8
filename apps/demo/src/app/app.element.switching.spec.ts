import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * UI-layer regression tests for the demo Karaoke page (<cdgplayer-demo-app>).
 *
 * The player is mocked with deferred load promises so several track selections
 * can overlap and settle out of order. The element must apply only the newest
 * selection's metadata / stage visibility / status, and must hide both picture
 * surfaces while a load is in flight so an old lyric frame or video frame can
 * never linger on the stage.
 */

const { createPlayerMock, createControlsModelMock, controlMocks } = vi.hoisted(
  () => {
    const createPlayerMock = vi.fn();
    const createControlsModelMock = vi.fn();
    const controlMocks = {
      createPlayPauseControl: vi.fn(() => ({ dispose: vi.fn() })),
      createCurrentTimeDisplay: vi.fn(() => ({ dispose: vi.fn() })),
      createProgressControl: vi.fn(() => ({ dispose: vi.fn() })),
      createDurationDisplay: vi.fn(() => ({ dispose: vi.fn() })),
      createVolumeControl: vi.fn(() => ({ dispose: vi.fn() })),
      createTempoControl: vi.fn(() => ({ dispose: vi.fn() })),
      createKeyControl: vi.fn(() => ({ dispose: vi.fn() })),
    };
    return { createPlayerMock, createControlsModelMock, controlMocks };
  },
);

vi.mock('@cxing/media-player', () => ({
  createPlayer: createPlayerMock,
}));

vi.mock('@cxing/media-playback-controls', () => ({
  createControlsModel: createControlsModelMock,
  ...controlMocks,
}));

import { AppElement } from './app.element';

type LoadResult = {
  metadata?: { title: string; artist: string };
  mediaKind?: 'audio' | 'video';
  hasGraphics?: boolean;
};

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flushMicrotasks = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const TAG_NAME = 'cdg-race-app';

interface RaceAppHarness {
  app: AppElement;
  input: HTMLInputElement;
  canvas: HTMLCanvasElement;
  video: HTMLVideoElement;
  status: HTMLElement;
  title: HTMLElement;
  shell: HTMLElement;
  player: {
    stop: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
    getState: ReturnType<typeof vi.fn>;
    load: ReturnType<typeof vi.fn>;
  };
  deferreds: Array<Deferred<LoadResult>>;
}

const registerElement = (): void => {
  if (!customElements.get(TAG_NAME)) {
    customElements.define(TAG_NAME, AppElement);
  }
};

const setInputFile = (input: HTMLInputElement, file: File): void => {
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: {
      item: (index: number) => (index === 0 ? file : null),
      length: 1,
      0: file,
    },
  });
};

const createHarness = (): RaceAppHarness => {
  document.body.innerHTML = '';

  const deferreds: Array<Deferred<LoadResult>> = [];
  const player = {
    addEventListener: vi.fn(),
    getState: vi.fn(() => ({ status: 'idle' })),
    stop: vi.fn(),
    dispose: vi.fn(),
    load: vi.fn(() => {
      const deferred = createDeferred<LoadResult>();
      deferreds.push(deferred);
      return deferred.promise;
    }),
  };

  const unsubscribe = vi.fn();
  const model = {
    subscribe: vi.fn((listener: (state: { status: string }) => void) => {
      listener({ status: 'idle' });
      return unsubscribe;
    }),
    togglePlayPause: vi.fn(async () => undefined),
    dispose: vi.fn(),
  };

  createPlayerMock.mockReturnValue(player);
  createControlsModelMock.mockReturnValue(model);
  for (const factory of Object.values(controlMocks)) {
    factory.mockImplementation(() => ({ dispose: vi.fn() }));
  }

  registerElement();
  const app = document.createElement(TAG_NAME) as AppElement;
  document.body.appendChild(app);

  const input = app.querySelector<HTMLInputElement>('#track-input');
  const canvas = app.querySelector<HTMLCanvasElement>('[data-role="canvas"]');
  const video = app.querySelector<HTMLVideoElement>('[data-role="video"]');
  const status = app.querySelector<HTMLElement>('[data-role="status"]');
  const title = app.querySelector<HTMLElement>(
    '[data-role="title-meta-title"]',
  );
  const shell = app.querySelector<HTMLElement>('[data-role="app-shell"]');

  if (!input || !canvas || !video || !status || !title || !shell) {
    throw new Error('Race harness failed to locate required DOM nodes.');
  }

  return {
    app,
    input,
    canvas,
    video,
    status,
    title,
    shell,
    player,
    deferreds,
  };
};

const selectFile = (
  harness: RaceAppHarness,
  name: string,
  type: string,
): File => {
  const file = new File(['payload'], name, { type });
  setInputFile(harness.input, file);
  harness.input.dispatchEvent(new Event('change'));
  return file;
};

describe('AppElement rapid track switching UI consistency', () => {
  let harness: RaceAppHarness | null = null;

  beforeEach(() => {
    vi.useRealTimers();
    createPlayerMock.mockReset();
    createControlsModelMock.mockReset();
    for (const factory of Object.values(controlMocks)) {
      factory.mockReset();
    }
  });

  afterEach(() => {
    harness?.app.remove();
    harness = null;
    document.body.innerHTML = '';
  });

  it('hides both picture surfaces immediately while a switch is loading', () => {
    harness = createHarness();

    selectFile(harness, 'song-a.zip', 'application/zip');
    selectFile(harness, 'movie-b.mp4', 'video/mp4');

    expect(harness.canvas.style.display).toBe('none');
    expect(harness.video.style.display).toBe('none');
    expect(harness.status.textContent).toBe('Loading track...');
    expect(harness.player.stop).toHaveBeenCalledTimes(2);
    expect(harness.player.load).toHaveBeenCalledTimes(2);
  });

  it('applies only the newest selection when older loads resolve out of order', async () => {
    harness = createHarness();

    // CDG/lyrics A -> pure video B -> CDG/lyrics C (the reported mixed loop).
    selectFile(harness, 'lyrics-a.zip', 'application/zip');
    selectFile(harness, 'video-b.mp4', 'video/mp4');
    selectFile(harness, 'lyrics-c.zip', 'application/zip');

    expect(harness.deferreds).toHaveLength(3);

    // Newest C resolves first.
    harness.deferreds[2]?.resolve({
      mediaKind: 'audio',
      hasGraphics: true,
      metadata: { title: 'Lyrics C', artist: 'Artist C' },
    });
    await flushMicrotasks();

    expect(harness.title.textContent).toBe('Lyrics C');
    expect(harness.canvas.style.display).toBe('block');
    expect(harness.video.style.display).toBe('none');
    expect(harness.status.textContent).toBe('Track loaded.');
    expect(harness.shell.classList.contains('has-graphics')).toBe(true);
    expect(harness.shell.classList.contains('has-video')).toBe(false);

    // Stale A (graphics) and B (video) resolve afterwards; they must not win.
    harness.deferreds[1]?.resolve({
      mediaKind: 'video',
      hasGraphics: false,
      metadata: { title: 'Video B', artist: 'Artist B' },
    });
    harness.deferreds[0]?.resolve({
      mediaKind: 'audio',
      hasGraphics: true,
      metadata: { title: 'Lyrics A', artist: 'Artist A' },
    });
    await flushMicrotasks();
    await flushMicrotasks();

    expect(harness.title.textContent).toBe('Lyrics C');
    expect(harness.canvas.style.display).toBe('block');
    expect(harness.video.style.display).toBe('none');
    expect(harness.status.textContent).toBe('Track loaded.');
    expect(harness.shell.classList.contains('has-graphics')).toBe(true);
    expect(harness.shell.classList.contains('has-video')).toBe(false);
  });

  it('keeps the newest pure-video selection when stale graphics results resolve late', async () => {
    harness = createHarness();

    selectFile(harness, 'lyrics-a.zip', 'application/zip');
    selectFile(harness, 'lyrics-b.zip', 'application/zip');
    selectFile(harness, 'movie-c.mp4', 'video/mp4');

    // Newest is a pure video track and resolves first.
    harness.deferreds[2]?.resolve({
      mediaKind: 'video',
      hasGraphics: false,
      metadata: { title: 'Movie C', artist: 'Director C' },
    });
    await flushMicrotasks();

    expect(harness.title.textContent).toBe('Movie C');
    expect(harness.canvas.style.display).toBe('none');
    expect(harness.video.style.display).toBe('block');
    expect(harness.shell.classList.contains('has-video')).toBe(true);
    expect(harness.shell.classList.contains('has-graphics')).toBe(false);

    // Older lyric tracks resolve late and must not resurrect the canvas.
    harness.deferreds[0]?.resolve({
      mediaKind: 'audio',
      hasGraphics: true,
      metadata: { title: 'Lyrics A', artist: 'Artist A' },
    });
    harness.deferreds[1]?.resolve({
      mediaKind: 'audio',
      hasGraphics: true,
      metadata: { title: 'Lyrics B', artist: 'Artist B' },
    });
    await flushMicrotasks();
    await flushMicrotasks();

    expect(harness.title.textContent).toBe('Movie C');
    expect(harness.canvas.style.display).toBe('none');
    expect(harness.video.style.display).toBe('block');
    expect(harness.status.textContent).toBe('Track loaded.');
  });

  it('does not let a stale successful load overwrite the newest failure state', async () => {
    harness = createHarness();

    selectFile(harness, 'slow-ok.zip', 'application/zip');
    selectFile(harness, 'broken-c.zip', 'application/zip');

    // Newest selection fails.
    harness.deferreds[1]?.reject(new Error('Broken zip payload'));
    await flushMicrotasks();

    expect(harness.status.textContent).toBe('Load failed: Broken zip payload');
    expect(harness.shell.classList.contains('has-track')).toBe(false);
    // Error path restores the canvas surface (with the stage in error layout).
    expect(harness.canvas.style.display).toBe('block');

    // The older load then succeeds; its stale callback must be ignored.
    harness.deferreds[0]?.resolve({
      mediaKind: 'audio',
      hasGraphics: true,
      metadata: { title: 'Stale Success', artist: 'Old' },
    });
    await flushMicrotasks();
    await flushMicrotasks();

    expect(harness.status.textContent).toBe('Load failed: Broken zip payload');
    expect(harness.title.textContent).toBe('');
    expect(harness.shell.classList.contains('has-track')).toBe(false);
  });

  it('invalidates pending UI callbacks when the element disconnects', async () => {
    harness = createHarness();
    selectFile(harness, 'pending.zip', 'application/zip');

    const pending = harness.deferreds[0];
    harness.app.remove();
    harness = null;

    // Resolving after teardown must not throw or touch the disposed element.
    pending?.resolve({
      mediaKind: 'audio',
      hasGraphics: true,
      metadata: { title: 'After Disconnect', artist: 'Ghost' },
    });
    await flushMicrotasks();
    await flushMicrotasks();

    // The mock player was disposed by the lifecycle teardown.
    expect(createPlayerMock).toHaveBeenCalled();
  });
});
