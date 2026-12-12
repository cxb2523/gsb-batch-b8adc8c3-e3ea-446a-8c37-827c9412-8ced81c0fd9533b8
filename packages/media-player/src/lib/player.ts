import {
  CDGPlayer,
  HEIGHT,
  WIDTH,
  type CdgRenderContext,
} from '@cxing/media-parser-cdg';
import { createScopedLogger } from '@cxing/logger';
import {
  createLoader,
  type CdgLoader,
  LoaderError,
  type LoadedTrack,
  type LoadedTrackMediaKind,
  type LoaderInput,
  type LoaderOptions,
  loadInWorker,
} from '@cxing/media-loader';
import { createRenderer, type CdgRenderer } from './renderer.js';
import {
  createAudioEngine,
  type CdgAudioEngine,
  type PlayerAudioEngineMode,
} from './audio-engine.js';
import {
  MAX_PITCH_SEMITONES,
  MAX_SEEK_PERCENT,
  MAX_TEMPO,
  MAX_VOLUME,
  MIN_PITCH_SEMITONES,
  MIN_SEEK_PERCENT,
  MIN_TEMPO,
  MIN_VOLUME,
} from './utils/player.constants.js';
import {
  asMilliseconds,
  canElementPlayMimeType,
  clamp,
  createInitialState,
} from './utils/player.functions.js';

/** Playback lifecycle states for high-level player consumers. */
export type PlayerStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'error';

/** Snapshot of externally observable player state. */
export interface PlayerState {
  status: PlayerStatus;
  trackId: string | null;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  playbackRate: number;
  pitchSemitones: number;
}

/** Input options for load requests. */
export interface PlayerLoadOptions {
  input: LoaderInput;
  loaderOptions?: LoaderOptions;
  autoplay?: boolean;
}

/** Construction options for CdgPlayer runtime wrapper. */
export interface CdgPlayerOptions {
  canvas: HTMLCanvasElement;
  audio: HTMLAudioElement;
  video?: HTMLVideoElement;
  loader?: CdgLoader;
  debug?: boolean;
  renderMode?: 'auto' | 'main-thread' | 'worker';
  loadTransport?: 'auto' | 'main-thread' | 'worker';
  audioEngineMode?: PlayerAudioEngineMode;
}

/** Event detail payload for `statechange` events. */
export interface PlayerStateChangeDetail {
  previous: PlayerState;
  next: PlayerState;
}

type CdgCorePlayerAsyncLoad = CDGPlayer & {
  loadAsync?: (args: { data: Uint8Array }) => Promise<CDGPlayer>;
};

/**
 * Thrown by a load request that was superseded by a newer `load()` call
 * (rapid track switching) or by player disposal. Stale loads unwind without
 * touching shared media/canvas state and without publishing an error state.
 */
export class PlayerLoadSupersededError extends Error {
  readonly code = 'LOAD_SUPERSEDED' as const;

  constructor(message = 'Load was superseded by a newer track request.') {
    super(message);
    this.name = 'PlayerLoadSupersededError';
  }
}

/**
 * Type guard for errors that signal an abandoned load. UI layers use this to
 * ignore stale rejections instead of showing a failure for the newest track.
 */
export const isPlayerLoadSupersededError = (
  errorValue: unknown,
): errorValue is PlayerLoadSupersededError =>
  errorValue instanceof PlayerLoadSupersededError ||
  (typeof errorValue === 'object' &&
    errorValue !== null &&
    (errorValue as { code?: unknown }).code === 'LOAD_SUPERSEDED');

/**
 * High-level karaoke player that orchestrates loading and audio playback.
 * CDG rendering/synchronization are enabled only when the loaded track includes
 * a graphics stream.
 */
export class CdgPlayer extends EventTarget {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly audio: HTMLAudioElement;
  private readonly video: HTMLVideoElement | null;
  private readonly loader: CdgLoader;
  private readonly ownsLoader: boolean;
  private readonly logger: ReturnType<typeof createScopedLogger>;
  private readonly debug: boolean;
  private readonly loadTransport: 'auto' | 'main-thread' | 'worker';
  private readonly cdgPlayer: CDGPlayer;
  private readonly renderer: CdgRenderer;
  private readonly audioEngineMode: PlayerAudioEngineMode;
  private readonly audioEnginesByMedia = new Map<
    HTMLMediaElement,
    CdgAudioEngine
  >();

  private audioEngine: CdgAudioEngine;
  private activeMedia: HTMLMediaElement;
  private activeMediaKind: LoadedTrackMediaKind = 'audio';

  private state: PlayerState = createInitialState();
  private currentObjectUrl: string | null = null;
  private hasGraphicsTrack = false;

  /**
   * Monotonic load generation. Every `load()` call claims the next token; any
   * async continuation whose captured generation no longer matches is stale
   * and must not mutate media elements, the canvas, or observable state. This
   * is the core guard against an old track's load result overwriting the
   * newest track during rapid switching.
   */
  private loadGeneration = 0;
  /** Abort controller for the most recent load; starting a new load aborts it. */
  private activeLoadController: AbortController | null = null;
  /** Set by dispose(); in-flight loads must unwind instead of attaching. */
  private disposed = false;

  /**
   * Creates a player bound to canvas/audio elements and optional strategy overrides.
   */
  constructor({
    canvas,
    audio,
    video,
    loader,
    debug = false,
    renderMode = 'auto',
    loadTransport = 'auto',
    audioEngineMode = 'auto',
  }: CdgPlayerOptions) {
    super();
    this.canvas = canvas;
    this.audio = audio;
    this.video = video ?? null;
    this.debug = debug;
    this.logger = createScopedLogger({ scope: 'cdg-player', debug });
    this.loader = loader ?? createLoader({ debug });
    this.ownsLoader = !loader;
    this.loadTransport = loadTransport;
    this.audioEngineMode = audioEngineMode;
    this.activeMedia = this.audio;

    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;

    const resolvedContext = this.canvas.getContext('2d');
    if (!resolvedContext) {
      throw new Error('Unable to create 2D context for karaoke player canvas.');
    }

    this.ctx = resolvedContext;
    this.ctx.imageSmoothingEnabled = false;

    this.renderer = createRenderer({
      mode: renderMode,
      canvas: this.canvas,
      ctx: this.ctx,
    });

    this.audioEngine = createAudioEngine({
      media: this.activeMedia,
      mode: audioEngineMode,
      debug,
    });
    this.audioEnginesByMedia.set(this.activeMedia, this.audioEngine);

    this.cdgPlayer = new CDGPlayer({
      afterRender: (renderContext: CdgRenderContext) => {
        this.renderer.render({ renderContext });
      },
    });

    this.audio.preload = 'auto';
    if (this.video) {
      this.video.preload = 'auto';
      this.video.controls = false;
      this.video.playsInline = true;
    }

    this.bindMediaListeners({ media: this.activeMedia });
  }

  /**
   * Returns immutable player state snapshot.
   */
  getState(): Readonly<PlayerState> {
    return this.state;
  }

  /**
   * Loads track assets and prepares playback for either karaoke (audio+graphics)
   * or audio-only content.
   *
   * Concurrent calls are generation-guarded: only the latest request may attach
   * media and publish `ready`. Older requests are aborted where the transport
   * supports it and their late results are discarded, so rapid switching
   * between lyric tracks and pure video tracks can never let an old load
   * overwrite the current track.
   */
  async load({
    input,
    loaderOptions,
    autoplay = false,
  }: PlayerLoadOptions): Promise<LoadedTrack> {
    // Claim the newest generation and cancel the previous in-flight load.
    const generation = ++this.loadGeneration;
    this.activeLoadController?.abort();
    const loadController = new AbortController();
    this.activeLoadController = loadController;
    const { signal } = loadController;

    // Reset the timeline immediately so the progress bar/time displays do not
    // linger on the previous track while the new one is loading.
    this.applyState({
      status: 'loading',
      trackId: null,
      currentTimeMs: 0,
      durationMs: 0,
    });
    // Wipe the graphics surface synchronously so the previous lyric frame can
    // never remain painted on the canvas during the switch.
    this.clearGraphicsSurface();

    this.logger.debug({
      message: 'load:start',
      generation,
      inputKind: input.kind,
      loadTransport: this.loadTransport,
      autoplay,
    });

    const ensureCurrent = (): void => {
      if (this.disposed || generation !== this.loadGeneration) {
        throw new PlayerLoadSupersededError();
      }
    };

    try {
      const useWorkerLoader = this.shouldUseWorkerLoader();
      this.logger.debug({
        message: 'load:transport-selected',
        generation,
        useWorkerLoader,
        loadTransport: this.loadTransport,
      });
      let loadedTrack: LoadedTrack;
      const effectiveLoaderOptions: LoaderOptions = {
        ...(loaderOptions ?? {}),
        debug: loaderOptions?.debug ?? this.debug,
        signal,
      };

      if (useWorkerLoader) {
        try {
          loadedTrack = await loadInWorker({
            input,
            options: effectiveLoaderOptions,
          });
          ensureCurrent();
          this.logger.debug({
            message: 'load:worker-success',
            generation,
            trackId: loadedTrack.trackId,
            sourceSummary: loadedTrack.sourceSummary,
          });
        } catch (errorValue: unknown) {
          // A superseded/aborted request must not trigger fallback work or
          // publish error state; the newest load owns the runtime now.
          if (generation !== this.loadGeneration || this.disposed) {
            throw errorValue instanceof PlayerLoadSupersededError
              ? errorValue
              : new PlayerLoadSupersededError();
          }

          this.logger.debug({ message: 'load:worker-error', errorValue });
          if (!this.shouldFallbackToMainThreadLoad({ errorValue })) {
            throw errorValue;
          }

          this.logger.debug({ message: 'load:fallback-main-thread' });

          loadedTrack = await this.loader.load({
            input,
            options: effectiveLoaderOptions,
          });
          ensureCurrent();
          this.logger.debug({
            message: 'load:main-thread-success-after-fallback',
            generation,
            trackId: loadedTrack.trackId,
            sourceSummary: loadedTrack.sourceSummary,
          });
        }
      } else {
        loadedTrack = await this.loader.load({
          input,
          options: effectiveLoaderOptions,
        });
        ensureCurrent();
        this.logger.debug({
          message: 'load:main-thread-success',
          generation,
          trackId: loadedTrack.trackId,
          sourceSummary: loadedTrack.sourceSummary,
        });
      }

      await this.attachLoadedTrack({ loadedTrack, generation, signal });
      ensureCurrent();

      this.applyState({
        status: 'ready',
        trackId: loadedTrack.trackId,
      });

      if (autoplay) {
        await this.play({ generation });
        ensureCurrent();
      }

      this.logger.debug({
        message: 'load:ready',
        generation,
        trackId: loadedTrack.trackId,
      });

      return loadedTrack;
    } catch (errorValue: unknown) {
      const isStale = this.disposed || generation !== this.loadGeneration;

      if (isStale) {
        // Stale loads (superseded by a newer switch or player disposal) must
        // not overwrite the newest load's status or emit a misleading error.
        this.logger.debug({
          message: 'load:stale-result-discarded',
          generation,
          currentGeneration: this.loadGeneration,
          errorValue,
        });
        throw errorValue instanceof PlayerLoadSupersededError
          ? errorValue
          : new PlayerLoadSupersededError();
      }

      this.logger.error({ message: 'load:error', errorValue });
      this.applyState({ status: 'error' });
      this.dispatchEvent(new CustomEvent('error', { detail: { errorValue } }));
      throw errorValue;
    } finally {
      if (this.activeLoadController === loadController) {
        this.activeLoadController = null;
      }
    }
  }

  /**
   * Starts media playback and, when graphics exist, advances CDG frame playback.
   *
   * A play request that is still settling when a newer track load starts must
   * not publish `playing` or start the CDG loop for the new track: its async
   * audio start belongs to the previous session. The generation check after
   * the await makes the tail a no-op in that case, leaving the newest load's
   * `ready` state as the single source of truth.
   */
  async play(options?: { generation?: number }): Promise<void> {
    const playGeneration = options?.generation ?? this.loadGeneration;
    this.logger.debug({
      message: 'play:called',
      generation: playGeneration,
      currentTime: this.activeMedia.currentTime,
      paused: this.activeMedia.paused,
      readyState: this.activeMedia.readyState,
      src: this.activeMedia.src,
      media: this.activeMedia,
    });
    try {
      await this.audioEngine.play();
      this.logger.debug({
        message: 'play:resolved',
        generation: playGeneration,
        currentTime: this.activeMedia.currentTime,
        paused: this.activeMedia.paused,
        readyState: this.activeMedia.readyState,
        src: this.activeMedia.src,
        media: this.activeMedia,
      });
    } catch (err) {
      this.logger.debug({ message: 'play:error', errorValue: err });
    }

    // A newer load (or disposal) took over while the play request was starting.
    // Do not let this stale continuation flip the new track into `playing`.
    if (this.disposed || playGeneration !== this.loadGeneration) {
      this.logger.debug({
        message: 'play:stale-continuation-skipped',
        playGeneration,
        currentGeneration: this.loadGeneration,
      });
      return;
    }

    if (this.hasGraphicsTrack) {
      // Re-anchor the lyric clock to the media's actual position so resume
      // after pause keeps the picture aligned with the progress bar.
      this.cdgPlayer.sync({
        ms: asMilliseconds({ seconds: this.activeMedia.currentTime }),
      });
      this.cdgPlayer.play();
    }
    this.applyState({ status: 'playing' });
  }

  /**
   * Pauses media playback and, when graphics exist, pauses CDG frame playback.
   */
  pause(): void {
    this.audioEngine.pause();
    if (this.hasGraphicsTrack) {
      this.cdgPlayer.stop();
    }

    // While a new track is loading its terminal state will be `ready`/`error`;
    // a stray pause (e.g. from a control toggle racing the switch) must not
    // publish `paused` and make the button look available for a not-yet-ready
    // track. Pause-before-any-load from idle still transitions to `paused`.
    if (this.state.status !== 'error' && this.state.status !== 'loading') {
      this.applyState({ status: 'paused' });
    }
  }

  /**
   * Stops playback and rewinds to beginning.
   */
  stop(): void {
    this.pause();
    this.audioEngine.stop();
    if (this.hasGraphicsTrack) {
      this.cdgPlayer.reset().render();
    }
    this.applyState({
      status: this.state.trackId ? 'ready' : 'idle',
      currentTimeMs: 0,
    });
  }

  /**
   * Seeks by percentage of track duration and re-syncs CDG timing when graphics
   * are present.
   */
  seek({ percentage }: { percentage: number }): void {
    if (
      !Number.isFinite(this.activeMedia.duration) ||
      this.activeMedia.duration <= 0
    ) {
      return;
    }

    const clampedPercentage = clamp({
      value: percentage,
      min: MIN_SEEK_PERCENT,
      max: MAX_SEEK_PERCENT,
    });
    const targetSeconds = (clampedPercentage / 100) * this.activeMedia.duration;
    const targetMs = asMilliseconds({ seconds: targetSeconds });
    this.activeMedia.currentTime = targetSeconds;
    if (this.hasGraphicsTrack) {
      // Absolute seek rebuilds the stateful CDG raster and renders immediately,
      // so the lyric picture follows the progress bar even while paused or when
      // dragging backwards. The frame loop re-anchors from the same target.
      this.cdgPlayer.seekToTime({ ms: targetMs });
    }
    this.applyState({
      currentTimeMs: targetMs,
    });
  }

  /**
   * Sets playback output volume.
   */
  setVolume({ value }: { value: number }): void {
    const nextVolume = clamp({
      value,
      min: MIN_VOLUME,
      max: MAX_VOLUME,
    });
    this.audioEngine.setVolume({ value: nextVolume });
    this.applyState({ volume: nextVolume });
  }

  /**
   * Backward-compatible alias for tempo adjustment.
   */
  setPlaybackRate({ value }: { value: number }): void {
    this.setTempo({ value });
  }

  /**
   * Sets tempo multiplier.
   */
  setTempo({ value }: { value: number }): void {
    const nextTempo = clamp({
      value,
      min: MIN_TEMPO,
      max: MAX_TEMPO,
    });
    this.audioEngine.setTempo({ value: nextTempo });
    this.applyState({ playbackRate: nextTempo });
  }

  /**
   * Sets key shift in semitones.
   */
  setPitchSemitones({ value }: { value: number }): void {
    const nextPitchSemitones = Math.round(
      clamp({
        value,
        min: MIN_PITCH_SEMITONES,
        max: MAX_PITCH_SEMITONES,
      }),
    );
    this.audioEngine.setPitchSemitones({ value: nextPitchSemitones });
    this.applyState({ pitchSemitones: nextPitchSemitones });
  }

  /**
   * Releases player resources and event listeners.
   */
  dispose(): void {
    this.logger.debug({ message: 'dispose:start' });

    // Invalidate any in-flight load so its async continuations cannot attach
    // media or publish state after teardown.
    this.disposed = true;
    this.loadGeneration += 1;
    this.activeLoadController?.abort();
    this.activeLoadController = null;

    this.stop();
    // Listeners may be attached to either media element depending on the last
    // track kind; detach from both so no handler outlives the player.
    this.unbindMediaListeners({ media: this.audio });
    if (this.video) {
      this.unbindMediaListeners({ media: this.video });
    }
    this.releaseObjectUrl();

    if (this.ownsLoader) {
      this.logger.debug({ message: 'dispose:loader' });
      this.loader.dispose();
    }

    this.logger.debug({ message: 'dispose:renderer' });
    this.renderer.dispose();
    this.logger.debug({ message: 'dispose:audioEngine' });
    for (const engine of new Set(this.audioEnginesByMedia.values())) {
      engine.dispose();
    }
    this.audioEnginesByMedia.clear();
    this.logger.debug({ message: 'dispose:done' });
  }

  /**
   * Stops the CDG frame loop and clears the display canvas immediately.
   *
   * Called at the start of every load so a previous lyric frame cannot linger
   * on the canvas while the next track is parsed/attached.
   */
  private clearGraphicsSurface(): void {
    this.cdgPlayer.stop();
    this.cdgPlayer.reset();
    this.renderer.clear();
  }

  /**
   * Pauses and detaches a media element's source so its decoder and buffered
   * resources can be released by the browser before the element is reused or
   * left inactive.
   */
  private detachMediaSource({ media }: { media: HTMLMediaElement }): void {
    media.pause();
    media.removeAttribute('src');
    media.load();
  }

  /**
   * Pushes the player's current volume/tempo/key state onto the active engine
   * and its underlying media element. Player preferences are track-independent
   * and must follow the selection across audio<->video element switches.
   */
  private applyPlaybackPreferencesToActiveEngine(): void {
    this.audioEngine.setVolume({ value: this.state.volume });
    this.audioEngine.setTempo({ value: this.state.playbackRate });
    this.audioEngine.setPitchSemitones({
      value: this.state.pitchSemitones,
    });
  }

  private async attachLoadedTrack({
    loadedTrack,
    generation,
    signal,
  }: {
    loadedTrack: LoadedTrack;
    generation: number;
    signal: AbortSignal;
  }): Promise<void> {
    const ensureCurrent = (): void => {
      if (this.disposed || generation !== this.loadGeneration) {
        throw new PlayerLoadSupersededError();
      }
    };

    const resolvedMediaKind: LoadedTrackMediaKind =
      loadedTrack.mediaKind ?? 'audio';
    const resolvedMediaMimeType =
      loadedTrack.mediaMimeType ?? loadedTrack.audioMimeType;

    // Resolve the target element first so a missing video element fails before
    // any shared runtime state is touched.
    const nextMedia = this.resolveMediaElementForTrack({ loadedTrack });

    this.logger.debug({
      message: 'attach:start',
      generation,
      trackId: loadedTrack.trackId,
      mediaKind: resolvedMediaKind,
      mediaMimeType: resolvedMediaMimeType,
      hasGraphics: loadedTrack.hasGraphics,
      cdgBytes: loadedTrack.cdgBytes?.byteLength ?? 0,
      audioBytes: loadedTrack.audioBuffer.byteLength,
    });

    // --- Graphics payload swap (async parse guarded at every yield) ---
    this.hasGraphicsTrack =
      loadedTrack.hasGraphics && loadedTrack.cdgBytes !== null;

    if (this.hasGraphicsTrack && loadedTrack.cdgBytes) {
      const cdgBytes = loadedTrack.cdgBytes;
      const corePlayer = this.cdgPlayer as CdgCorePlayerAsyncLoad;
      if (typeof corePlayer.loadAsync === 'function') {
        this.logger.debug({ message: 'attach:core-loadAsync', generation });
        await corePlayer.loadAsync({ data: cdgBytes });
      } else {
        this.logger.debug({ message: 'attach:core-load-sync', generation });
        this.cdgPlayer.load({ data: cdgBytes });
      }
      ensureCurrent();
      // Paint the freshly loaded (but not yet playing) frame state.
      this.cdgPlayer.reset().render();
    } else {
      // Pure video / audio-only track: never leave the previous CDG frame on
      // the display canvas.
      this.clearGraphicsSurface();
    }

    if (
      resolvedMediaKind === 'video' &&
      !canElementPlayMimeType({
        media: nextMedia,
        mimeType: resolvedMediaMimeType,
      })
    ) {
      throw new Error(
        `This browser cannot play ${resolvedMediaKind} format ${resolvedMediaMimeType}.`,
      );
    }

    // --- Media element switch ---
    // Detach the OLD element before binding the NEW one so old decoders,
    // object URLs and listeners are released promptly and a stale event from
    // the old element cannot drive new state.
    if (this.activeMedia !== nextMedia) {
      const previousMedia = this.activeMedia;
      this.unbindMediaListeners({ media: previousMedia });
      this.detachMediaSource({ media: previousMedia });

      this.activeMedia = nextMedia;

      const cachedEngine = this.audioEnginesByMedia.get(this.activeMedia);
      if (cachedEngine) {
        this.audioEngine = cachedEngine;
        this.logger.debug({
          message: 'audioEngine:reused',
          generation,
          mode: this.audioEngine.mode,
          media: this.activeMedia,
        });
      } else {
        this.logger.debug({
          message: 'audioEngine:create',
          generation,
          media: this.activeMedia,
        });
        this.audioEngine = createAudioEngine({
          media: this.activeMedia,
          mode: this.audioEngineMode,
          debug: this.debug,
        });
        this.audioEnginesByMedia.set(this.activeMedia, this.audioEngine);
        this.logger.debug({
          message: 'audioEngine:created',
          generation,
          mode: this.audioEngine.mode,
          media: this.activeMedia,
        });
      }

      // Volume/tempo/key are player-level preferences that must follow the
      // selection across audio<->video element switches.
      this.applyPlaybackPreferencesToActiveEngine();

      this.logger.debug({
        message: 'attachLoadedTrack:active-media-switched',
        generation,
        src: this.activeMedia.src,
        paused: this.activeMedia.paused,
        readyState: this.activeMedia.readyState,
        media: this.activeMedia,
      });

      this.bindMediaListeners({ media: this.activeMedia });
      this.logger.debug({
        message: 'bindMediaListeners',
        generation,
        media: this.activeMedia,
      });
    }

    this.activeMediaKind = resolvedMediaKind;

    // Release the previous object URL (its source was detached above when the
    // element changed) and bind the new blob URL.
    this.releaseObjectUrl();
    const mediaBlob = new Blob([loadedTrack.audioBuffer], {
      type: resolvedMediaMimeType,
    });

    this.currentObjectUrl = URL.createObjectURL(mediaBlob);
    nextMedia.src = this.currentObjectUrl;
    nextMedia.load();

    // Make sure the other (now inactive) media element has no source left, so
    // its decoded buffers and object URL reference are fully released.
    const inactiveMedia = nextMedia === this.audio ? this.video : this.audio;
    if (inactiveMedia && inactiveMedia !== nextMedia && inactiveMedia.src) {
      this.unbindMediaListeners({ media: inactiveMedia });
      this.detachMediaSource({ media: inactiveMedia });
    }

    if (resolvedMediaKind === 'video') {
      await this.waitForMediaCanPlay({
        media: nextMedia,
        mediaKind: resolvedMediaKind,
        signal,
      });
      ensureCurrent();
    }

    this.logger.debug({
      message: 'attach:media-bound',
      generation,
      mediaKind: this.activeMediaKind,
      objectUrl: this.currentObjectUrl,
    });
  }

  private releaseObjectUrl(): void {
    if (!this.currentObjectUrl) {
      return;
    }

    URL.revokeObjectURL(this.currentObjectUrl);
    this.currentObjectUrl = null;
  }

  private resolveMediaElementForTrack({
    loadedTrack,
  }: {
    loadedTrack: LoadedTrack;
  }): HTMLMediaElement {
    const resolvedMediaKind: LoadedTrackMediaKind =
      loadedTrack.mediaKind ?? 'audio';

    if (resolvedMediaKind === 'video') {
      if (!this.video) {
        throw new Error(
          'Loaded video media but no video element was provided to the player.',
        );
      }

      return this.video;
    }

    return this.audio;
  }

  private async waitForMediaCanPlay({
    media,
    mediaKind,
    signal,
  }: {
    media: HTMLMediaElement;
    mediaKind: LoadedTrackMediaKind;
    signal?: AbortSignal | undefined;
  }): Promise<void> {
    if (signal?.aborted) {
      throw new PlayerLoadSupersededError();
    }

    if (mediaKind === 'video' && media instanceof HTMLVideoElement) {
      await this.waitForVideoMetadata({ video: media, signal });
      if (media.videoWidth <= 0 || media.videoHeight <= 0) {
        throw new Error('Video track could not be decoded by this browser.');
      }
    }

    if (media.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const onCanPlay = (): void => {
        cleanup();
        resolve();
      };

      const onError = (): void => {
        cleanup();
        reject(new Error(`Unable to load ${mediaKind} media in this browser.`));
      };

      const onAbort = (): void => {
        cleanup();
        reject(new PlayerLoadSupersededError());
      };

      const cleanup = (): void => {
        media.removeEventListener('canplay', onCanPlay);
        media.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
      };

      media.addEventListener('canplay', onCanPlay, { once: true });
      media.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private async waitForVideoMetadata({
    video,
    signal,
  }: {
    video: HTMLVideoElement;
    signal?: AbortSignal | undefined;
  }): Promise<void> {
    if (signal?.aborted) {
      throw new PlayerLoadSupersededError();
    }

    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const onLoadedMetadata = (): void => {
        cleanup();
        resolve();
      };

      const onError = (): void => {
        cleanup();
        reject(new Error('Unable to read video metadata in this browser.'));
      };

      const onAbort = (): void => {
        cleanup();
        reject(new PlayerLoadSupersededError());
      };

      const cleanup = (): void => {
        video.removeEventListener('loadedmetadata', onLoadedMetadata);
        video.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
      };

      video.addEventListener('loadedmetadata', onLoadedMetadata, {
        once: true,
      });
      video.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private bindMediaListeners({ media }: { media: HTMLMediaElement }): void {
    this.logger.debug({ message: 'bindMediaListeners', media });
    media.addEventListener('timeupdate', this.handleTimeUpdate);
    media.addEventListener('play', this.handlePlay);
    media.addEventListener('pause', this.handlePause);
    media.addEventListener('ended', this.handleEnded);
    this.logger.debug({
      message: 'bindMediaListeners:attached',
      listeners: ['timeupdate', 'play', 'pause', 'ended'],
      media,
    });
  }

  private unbindMediaListeners({ media }: { media: HTMLMediaElement }): void {
    this.logger.debug({ message: 'unbindMediaListeners', media });
    media.removeEventListener('timeupdate', this.handleTimeUpdate);
    media.removeEventListener('play', this.handlePlay);
    media.removeEventListener('pause', this.handlePause);
    media.removeEventListener('ended', this.handleEnded);
    this.logger.debug({
      message: 'unbindMediaListeners:detached',
      listeners: ['timeupdate', 'play', 'pause', 'ended'],
      media,
    });
  }

  private shouldUseWorkerLoader(): boolean {
    if (this.loadTransport === 'main-thread') {
      return false;
    }

    if (this.loadTransport === 'worker') {
      return true;
    }

    if (!this.ownsLoader) {
      return false;
    }

    return typeof Worker === 'function';
  }

  private shouldFallbackToMainThreadLoad({
    errorValue,
  }: {
    errorValue: unknown;
  }): boolean {
    if (this.loadTransport !== 'auto' || !this.ownsLoader) {
      return false;
    }

    if (!(errorValue instanceof LoaderError)) {
      return true;
    }

    const loaderError = errorValue as LoaderError;
    return loaderError.code === 'INTERNAL' || loaderError.code === 'ABORTED';
  }

  private applyState(nextStatePatch: Partial<PlayerState>): void {
    const previous = this.state;
    const next = { ...previous, ...nextStatePatch };
    this.state = next;

    // `statechange` is the primary external state notification contract.
    this.dispatchEvent(
      new CustomEvent<PlayerStateChangeDetail>('statechange', {
        detail: {
          previous,
          next,
        },
      }),
    );
  }

  private handleTimeUpdate = (event: Event): void => {
    const sourceMedia = event.currentTarget as HTMLMediaElement | null;
    // Ignore stray time updates from an element a newer switch has detached;
    // only the active media owns the timeline.
    if (sourceMedia && sourceMedia !== this.activeMedia) {
      return;
    }
    // While a switch is loading, events may still belong to the previous
    // resource on a reused element; the in-flight load owns the timeline.
    if (this.state.status === 'loading') {
      return;
    }

    const timeMs = asMilliseconds({ seconds: this.activeMedia.currentTime });
    const durationMs = asMilliseconds({ seconds: this.activeMedia.duration });
    // Audio timeline is always tracked; CDG sync is only needed when graphics exist.
    if (this.hasGraphicsTrack) {
      this.cdgPlayer.sync({ ms: timeMs });
    }
    this.applyState({ currentTimeMs: timeMs, durationMs });
  };

  private handlePlay = (event: Event): void => {
    const sourceMedia = event.currentTarget as HTMLMediaElement | null;
    if (sourceMedia && sourceMedia !== this.activeMedia) {
      return;
    }
    if (this.state.status === 'loading') {
      return;
    }

    this.logger.debug({
      message: 'handlePlay',
      currentTime: this.activeMedia.currentTime,
      media: this.activeMedia,
    });
    if (this.hasGraphicsTrack) {
      this.cdgPlayer.play();
    }
    this.applyState({ status: 'playing' });
  };

  private handlePause = (event: Event): void => {
    const sourceMedia = event.currentTarget as HTMLMediaElement | null;
    if (sourceMedia && sourceMedia !== this.activeMedia) {
      return;
    }

    this.logger.debug({
      message: 'handlePause',
      currentTime: this.activeMedia.currentTime,
      media: this.activeMedia,
    });
    if (this.hasGraphicsTrack) {
      this.cdgPlayer.stop();
    }
    // A pause event arriving while a new track loads is teardown of the old
    // resource; the load's own terminal transition is the source of truth.
    if (
      this.state.status !== 'error' &&
      this.state.status !== 'idle' &&
      this.state.status !== 'loading'
    ) {
      this.applyState({ status: 'paused' });
    }
  };

  private handleEnded = (event: Event): void => {
    const sourceMedia = event.currentTarget as HTMLMediaElement | null;
    if (sourceMedia && sourceMedia !== this.activeMedia) {
      return;
    }
    if (this.state.status === 'loading') {
      return;
    }

    this.logger.debug({
      message: 'handleEnded',
      currentTime: this.activeMedia.currentTime,
      media: this.activeMedia,
    });
    if (this.hasGraphicsTrack) {
      this.cdgPlayer.stop();
    }
    this.applyState({ status: 'ready', currentTimeMs: 0 });
  };
}

/**
 * Factory helper for constructing a CdgPlayer from named options.
 */
export const createPlayer = ({
  options,
}: {
  options: CdgPlayerOptions;
}): CdgPlayer => new CdgPlayer(options);
