// WorkbenchController: the single source of truth for the browser workbench.
//
// Every visible view (waveform, selected-frame spectrum, spectrogram) is
// rendered from one atomically committed CommittedDataset. Parameter changes
// go through a generation-tracked build pipeline:
//
//   updateParams/loadSource
//        -> coalesced build request (synchronous bursts collapse to the last)
//        -> serial pump with per-job cancellation tokens
//        -> buildWorkbenchDataset (resample -> pyramid -> analysis)
//        -> stale jobs are dropped without committing
//        -> commit once -> one render frame paints all three canvases
//
// Because commits are ordered and a job whose token has been superseded can
// never publish, an older parameter set can never paint after the newest one.
// Switching recordings drops the previous source together with its rate
// cache; the renderer drops its pixel cache on the same boundary.

import { analyzeAudio, type AudioAnalysis } from '../analysis.js';
import { AudioBuffer } from '../core/buffer.js';
import { downmixToMono } from '../core/downmix.js';
import { rms } from '../core/features-time.js';
import { linToDb } from '../core/spectrum.js';
import { buildPyramid, type Pyramid } from '../core/pyramid.js';
import { resampleMono } from '../core/resample.js';
import type { WindowType } from '../core/window.js';
import type { PaletteName } from './palette.js';
import { Viewport, type ViewRange } from './viewport.js';

export type WorkbenchMode = 'recording' | 'microphone';
export type SourceKind = 'synthetic' | 'file';

/** `resampleTarget === 0` means "keep the recording's native sample rate". */
export interface WorkbenchParams {
  fftSize: number;
  window: WindowType;
  resampleTarget: number;
}

export interface WorkbenchDisplay {
  floor: number;
  palette: PaletteName;
  frequencyScale: 'linear' | 'log';
}

export interface WorkbenchSource {
  readonly id: number;
  readonly audio: AudioBuffer;
  readonly name: string;
  readonly kind: SourceKind;
  /** Bounded per-source resampled waveforms, keyed by target sample rate. */
  readonly rateCache: Map<number, Float32Array>;
}

/**
 * One complete, immutable description of a recording under one parameter set.
 * All three plots read from the same object, so they can never describe
 * different parameter generations.
 */
export interface CommittedDataset {
  readonly sourceId: number;
  readonly commitSeq: number;
  readonly params: WorkbenchParams;
  readonly sampleRate: number;
  /** Mono samples at `sampleRate` (resampled when requested). */
  readonly samples: Float32Array;
  readonly pyramid: Pyramid;
  readonly analysis: AudioAnalysis;
  readonly resampled: boolean;
}

export interface BuildRequest {
  readonly source: WorkbenchSource;
  readonly params: WorkbenchParams;
}

export interface MicLiveState {
  sampleRate: number;
  fftSize: number;
  /** Most recent time-domain block (one AudioSession read). */
  timeDomain: Float32Array;
  /** Bounded rolling history of frequency bins, oldest first. */
  frames: readonly Float32Array[];
  times: readonly number[];
  latestRms: number;
  elapsedMs: number;
}

export interface RecordingViewModel {
  readonly mode: 'recording';
  /** Null only for the brief first paint before the initial build commits. */
  readonly dataset: CommittedDataset | null;
  readonly range: ViewRange;
  readonly frameIndex: number;
  readonly display: WorkbenchDisplay;
}

export interface MicrophoneViewModel {
  readonly mode: 'microphone';
  readonly mic: MicLiveState;
  readonly display: WorkbenchDisplay;
}

export type WorkbenchViewModel = RecordingViewModel | MicrophoneViewModel;

/** Implemented by the DOM canvas renderer; tests supply a recording fake. */
export interface WorkbenchRenderer {
  renderRecording(view: RecordingViewModel): void;
  renderMicrophone(view: MicrophoneViewModel): void;
  /** Release cached raster data (called when the active source changes). */
  clearCache?(): void;
  dispose?(): void;
}

/** DOM-facing, already-formatted snapshot used by the demo chrome. */
export interface WorkbenchChrome {
  mode: WorkbenchMode;
  busy: boolean;
  sourceTitle: string;
  sourceDetail: string;
  durationText: string;
  rmsText: string;
  centroidText: string;
  resolutionText: string;
  nyquistText: string;
  frameTimeText: string;
  spectrumModeText: string;
  frameCountText: string;
  spectrogramEndText: string;
  rangeStartText: string;
  rangeEndText: string;
  legendFloorText: string;
  sliderMax: number;
  sliderValue: number;
  palette: PaletteName;
  floor: number;
}

export interface WorkbenchInspection {
  disposed: boolean;
  mode: WorkbenchMode;
  busy: boolean;
  source: {
    id: number;
    name: string;
    kind: SourceKind;
    sampleRate: number;
    numSamples: number;
    rateCacheSize: number;
  } | null;
  params: WorkbenchParams;
  display: WorkbenchDisplay;
  frameIndex: number;
  range: ViewRange;
  viewportLength: number;
  committed: {
    sourceId: number;
    commitSeq: number;
    params: WorkbenchParams;
    sampleRate: number;
    samplesLength: number;
    pyramidLevels: number;
    frames: number;
    fftSize: number;
    window: WindowType;
    bins: number;
    firstFrameBins: number;
  } | null;
  microphone: { frames: number; historyLimit: number; sampleRate: number } | null;
}

export interface WorkbenchControllerOptions {
  renderer: WorkbenchRenderer;
  params?: Partial<WorkbenchParams>;
  display?: Partial<WorkbenchDisplay>;
  /** Coalesce canvas paints to one per animation frame in the browser. */
  scheduleFrame?: (callback: () => void) => number;
  /** Coalesce synchronous parameter bursts into a single build. */
  scheduleBuild?: (run: () => void) => void;
  /** Cancellation/coalescing boundary before a dataset build. */
  yieldStage?: () => Promise<void>;
  /** Override the heavy build (tests use a deferred promise to race). */
  buildDataset?: (request: BuildRequest) => Promise<CommittedDataset> | CommittedDataset;
  onError?: (error: unknown) => void;
}

export const DEFAULT_WORKBENCH_PARAMS: WorkbenchParams = {
  fftSize: 1024,
  window: 'hann',
  resampleTarget: 0,
};

export const DEFAULT_WORKBENCH_DISPLAY: WorkbenchDisplay = {
  floor: -100,
  palette: 'ocean',
  frequencyScale: 'log',
};

/** Microphone spectrogram history is capped so memory cannot grow without bound. */
export const MIC_HISTORY_LIMIT = 128;

/** Keep at most this many resampled rates per recording. */
export const RATE_CACHE_LIMIT = 6;

let commitSequence = 0;
let sourceSequence = 0;

const resolvedMicrotask = (): Promise<void> => Promise.resolve();

function defaultScheduleFrame(callback: () => void): number {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return globalThis.requestAnimationFrame(() => callback());
  }
  queueMicrotask(callback);
  return 0;
}

function clampFrame(index: number, frameCount: number): number {
  const max = Math.max(0, frameCount - 1);
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(max, Math.trunc(index)));
}

/** 48000 -> "48", 22050 -> "22.05", 11025 -> "11.025". */
function formatKilohertz(sampleRate: number): string {
  return String(Number((sampleRate / 1000).toFixed(3)));
}

/**
 * Build the complete dataset for one request. Pure apart from the shared,
 * source-scoped rate cache. All edge cases (empty/one-sample/silent audio)
 * are handled by the core analysis and rendering layers.
 */
export function buildWorkbenchDataset(request: BuildRequest): CommittedDataset {
  const { source, params } = request;
  const audio = source.audio;
  const nativeMono = downmixToMono(audio).getChannel(0);

  let sampleRate = audio.sampleRate;
  let samples: Float32Array = nativeMono;
  let resampled = false;
  const target = params.resampleTarget;

  if (Number.isFinite(target) && target > 0 && target !== audio.sampleRate) {
    let converted = source.rateCache.get(target);
    if (!converted) {
      converted = resampleMono(nativeMono, audio.sampleRate, target, 'linear');
      source.rateCache.set(target, converted);
      if (source.rateCache.size > RATE_CACHE_LIMIT) {
        const oldest = source.rateCache.keys().next();
        if (!oldest.done && oldest.value !== undefined) source.rateCache.delete(oldest.value);
      }
    }
    samples = converted;
    sampleRate = target;
    resampled = true;
  }

  // Keep roughly 1000 time columns regardless of length, matching the demo's
  // responsive hop heuristic while honoring the selected FFT quarter-hop.
  const hopSize = Math.max(params.fftSize / 4, Math.ceil(samples.length / 1000));
  const analysisSource = resampled
    ? new AudioBuffer(sampleRate, 1, samples.length, [samples])
    : audio;
  const analysis = analyzeAudio(analysisSource, {
    fftSize: params.fftSize,
    hopSize,
    window: params.window,
  });
  const pyramid = buildPyramid(samples);

  commitSequence += 1;
  return {
    sourceId: source.id,
    commitSeq: commitSequence,
    params: { ...params },
    sampleRate,
    samples,
    pyramid,
    analysis,
    resampled,
  };
}

interface BuildJob {
  id: number;
  cancelled: boolean;
}

type ChromeListener = (chrome: WorkbenchChrome) => void;

export class WorkbenchController {
  private readonly renderer: WorkbenchRenderer;
  private readonly scheduleFrame: (callback: () => void) => number;
  private readonly scheduleBuild: (run: () => void) => void;
  private readonly yieldStage: () => Promise<void>;
  private readonly buildDatasetImpl: (
    request: BuildRequest,
  ) => Promise<CommittedDataset> | CommittedDataset;
  private readonly onError?: (error: unknown) => void;

  private params: WorkbenchParams;
  private display: WorkbenchDisplay;
  private source: WorkbenchSource | null = null;
  private committed: CommittedDataset | null = null;
  private viewport = new Viewport(0);
  private frameIndex = 0;
  private mode: WorkbenchMode = 'recording';
  private disposed = false;

  // Build pipeline state.
  private desired: BuildRequest | null = null;
  private buildQueued = false;
  private pumping = false;
  private pumpDone: Promise<void> = Promise.resolve();
  private activeJob: BuildJob | null = null;
  private jobSequence = 0;

  // Render coalescing.
  private renderQueued = false;

  // Microphone rolling state (bounded).
  private micSampleRate = 48000;
  private micFftSize = 2048;
  private micTimeDomain: Float32Array = new Float32Array(0);
  private micFrames: Float32Array[] = [];
  private micTimes: number[] = [];
  private micLatestRms = 0;
  private micFirstTime: number | null = null;
  private micLastTime = 0;

  private readonly listeners = new Set<ChromeListener>();

  constructor(options: WorkbenchControllerOptions) {
    this.renderer = options.renderer;
    this.params = { ...DEFAULT_WORKBENCH_PARAMS, ...options.params };
    this.display = { ...DEFAULT_WORKBENCH_DISPLAY, ...options.display };
    this.scheduleFrame = options.scheduleFrame ?? defaultScheduleFrame;
    this.scheduleBuild = options.scheduleBuild ?? ((run) => queueMicrotask(run));
    this.yieldStage = options.yieldStage ?? resolvedMicrotask;
    this.buildDatasetImpl = options.buildDataset ?? buildWorkbenchDataset;
    this.onError = options.onError;
  }

  // ------------------------------------------------------------------ events

  subscribe(listener: ChromeListener): () => void {
    this.listeners.add(listener);
    listener(this.getChrome());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChrome(): void {
    if (this.disposed) return;
    const chrome = this.getChrome();
    for (const listener of this.listeners) listener(chrome);
  }

  // ------------------------------------------------------------- source load

  /**
   * Replace the active recording. The previous source, its resample cache and
   * the renderer's raster cache are released immediately; the view resets to
   * the full range and frame zero. A build for the new source is coalesced.
   */
  loadSource(audio: AudioBuffer, name: string, kind: SourceKind = 'file'): void {
    if (this.disposed) return;
    sourceSequence += 1;
    const source: WorkbenchSource = {
      id: sourceSequence,
      audio,
      name,
      kind,
      rateCache: new Map<number, Float32Array>(),
    };
    this.source = source;
    this.committed = null;
    this.frameIndex = 0;
    this.mode = 'recording';
    this.viewport = new Viewport(audio.numSamples);
    this.resetMicrophoneState();
    this.renderer.clearCache?.();
    this.emitChrome();
    this.scheduleRender();
    this.requestBuild();
  }

  get currentSource(): WorkbenchSource | null {
    return this.source;
  }

  get currentAudio(): AudioBuffer | null {
    return this.source?.audio ?? null;
  }

  get currentMode(): WorkbenchMode {
    return this.mode;
  }

  get isBusy(): boolean {
    return this.buildQueued || this.pumping || this.activeJob !== null;
  }

  get currentFrameIndex(): number {
    return this.frameIndex;
  }

  get analysisFrameCount(): number {
    return this.committed?.analysis.frames.length ?? 0;
  }

  /** The analysis of the currently committed parameter set (exports). */
  get analysis(): AudioAnalysis | null {
    return this.committed?.analysis ?? null;
  }

  get range(): ViewRange {
    return this.viewport.range;
  }

  get currentParams(): WorkbenchParams {
    return { ...this.params };
  }

  get currentDisplay(): WorkbenchDisplay {
    return { ...this.display };
  }

  // ---------------------------------------------------------- parameter edits

  /**
   * Replace analysis parameters. Values are merged field-by-field so callers
   * may pass the complete control state or a partial patch. Every call bumps
   * the desired generation; synchronous bursts collapse to the final values.
   */
  updateParams(patch: Partial<WorkbenchParams>): void {
    if (this.disposed) return;
    this.params = { ...this.params, ...patch };
    if (!this.source) return;
    this.requestBuild();
  }

  updateDisplay(patch: Partial<WorkbenchDisplay>): void {
    if (this.disposed) return;
    this.display = { ...this.display, ...patch };
    this.emitChrome();
    this.scheduleRender();
  }

  // ------------------------------------------------------------- view state

  zoom(factor: number, anchor = 0.5): ViewRange {
    const range = this.viewport.zoom(factor, anchor);
    this.afterViewChange();
    return range;
  }

  pan(delta: number): ViewRange {
    const range = this.viewport.pan(delta);
    this.afterViewChange();
    return range;
  }

  resetView(): ViewRange {
    const range = this.viewport.reset();
    this.afterViewChange();
    return range;
  }

  setFrame(index: number): void {
    if (this.disposed) return;
    this.frameIndex = clampFrame(index, this.analysisFrameCount);
    this.emitChrome();
    this.scheduleRender();
  }

  /** Force a repaint on the next animation frame (resize, external invalidation). */
  requestRender(): void {
    this.scheduleRender();
  }

  private afterViewChange(): void {
    this.emitChrome();
    this.scheduleRender();
  }

  // ------------------------------------------------------------ microphone

  enterMic(info: { sampleRate?: number; fftSize?: number } = {}): void {
    if (this.disposed) return;
    this.mode = 'microphone';
    this.micSampleRate = info.sampleRate ?? 48000;
    this.micFftSize = info.fftSize ?? 2048;
    this.resetMicrophoneState();
    this.emitChrome();
    this.scheduleRender();
  }

  /**
   * Feed one throttled live block. The history ring is bounded to
   * MIC_HISTORY_LIMIT frames and old arrays are dropped (shifted) so memory
   * stays flat during long microphone sessions.
   */
  pushMicTick(tick: { timeDomain: Float32Array; spectrum: Float32Array; time: number }): void {
    if (this.disposed || this.mode !== 'microphone') return;
    this.micTimeDomain = tick.timeDomain;
    this.micFrames.push(tick.spectrum);
    this.micTimes.push(tick.time);
    if (this.micFrames.length > MIC_HISTORY_LIMIT) {
      this.micFrames.shift();
      this.micTimes.shift();
    }
    if (this.micFirstTime === null) this.micFirstTime = tick.time;
    this.micLastTime = tick.time;
    this.micLatestRms = rms(tick.timeDomain);
    this.emitChrome();
    this.scheduleRender();
  }

  exitMic(): void {
    if (this.disposed || this.mode !== 'microphone') return;
    this.mode = 'recording';
    this.resetMicrophoneState();
    this.emitChrome();
    this.scheduleRender();
  }

  private resetMicrophoneState(): void {
    this.micTimeDomain = new Float32Array(0);
    this.micFrames = [];
    this.micTimes = [];
    this.micLatestRms = 0;
    this.micFirstTime = null;
    this.micLastTime = 0;
  }

  // ------------------------------------------------------------- build pump

  private makeRequest(): BuildRequest {
    return { source: this.source!, params: { ...this.params } };
  }

  private requestBuild(): void {
    if (!this.source || this.disposed) return;
    this.desired = this.makeRequest();
    // A build already in flight is superseded: its result must not publish.
    if (this.activeJob) this.activeJob.cancelled = true;
    if (this.buildQueued || this.pumping) return;
    this.buildQueued = true;
    this.scheduleBuild(() => {
      this.buildQueued = false;
      this.pumping = true;
      this.pumpDone = this.runPump();
    });
  }

  private async runPump(): Promise<void> {
    this.emitChrome();
    try {
      while (!this.disposed) {
        const request = this.desired;
        if (!request) break;
        this.desired = null;

        const job: BuildJob = { id: ++this.jobSequence, cancelled: false };
        this.activeJob = job;

        // Coalescing/cancellation boundary. Synchronous bursts that queued a
        // build before this pump started are already collapsed into `desired`;
        // requests arriving here mark the job cancelled.
        await this.yieldStage();
        if (this.disposed) break;
        if (job.cancelled) continue;

        let dataset: CommittedDataset;
        try {
          dataset = await this.buildDatasetImpl(request);
        } catch (error) {
          if (!job.cancelled && !this.disposed) this.reportError(error);
          continue;
        }
        if (this.disposed) break;
        // Stale generation or a recording switch: never publish this result.
        if (job.cancelled || request.source.id !== this.source?.id) continue;

        this.commitDataset(dataset);
      }
    } finally {
      this.activeJob = null;
      this.pumping = false;
      this.emitChrome();
    }
  }

  private reportError(error: unknown): void {
    if (this.onError) this.onError(error);
  }

  private commitDataset(dataset: CommittedDataset): void {
    this.committed = dataset;

    // Keep the user's zoom across FFT/window changes (same sample count);
    // map the range proportionally when the effective rate/length changes.
    const previousLength = this.viewport.length;
    const previousRange = this.viewport.range;
    if (dataset.samples.length !== previousLength) {
      const next = new Viewport(dataset.samples.length);
      if (previousLength > 0 && dataset.samples.length > 0) {
        next.set(
          (previousRange.start / previousLength) * dataset.samples.length,
          (previousRange.end / previousLength) * dataset.samples.length,
        );
      }
      this.viewport = next;
    }

    this.frameIndex = clampFrame(this.frameIndex, dataset.analysis.frames.length);
    this.emitChrome();
    this.scheduleRender();
  }

  /** Resolves once every queued/in-flight build has settled (test/probe hook). */
  async whenIdle(): Promise<void> {
    for (let attempt = 0; attempt < 10000; attempt++) {
      if (!this.buildQueued && !this.pumping && !this.desired && this.activeJob === null) {
        return;
      }
      await this.pumpDone.catch(() => undefined);
      await Promise.resolve();
    }
  }

  // ---------------------------------------------------------------- rendering

  private scheduleRender(): void {
    if (this.renderQueued || this.disposed) return;
    this.renderQueued = true;
    this.scheduleFrame(() => {
      this.renderQueued = false;
      this.paint();
    });
  }

  private paint(): void {
    if (this.disposed) return;
    if (this.mode === 'microphone') {
      this.renderer.renderMicrophone({
        mode: 'microphone',
        mic: this.micState(),
        display: { ...this.display },
      });
    } else {
      this.renderer.renderRecording({
        mode: 'recording',
        dataset: this.committed,
        range: this.viewport.range,
        frameIndex: this.frameIndex,
        display: { ...this.display },
      });
    }
  }

  private micState(): MicLiveState {
    const first = this.micFirstTime ?? this.micLastTime;
    return {
      sampleRate: this.micSampleRate,
      fftSize: this.micFftSize,
      timeDomain: this.micTimeDomain,
      frames: this.micFrames,
      times: this.micTimes,
      latestRms: this.micLatestRms,
      elapsedMs: Math.max(0, this.micLastTime - first),
    };
  }

  // ------------------------------------------------------------------ chrome

  private getChrome(): WorkbenchChrome {
    const display = this.display;
    const busy = this.isBusy;

    if (this.mode === 'microphone') {
      const mic = this.micState();
      const elapsedSeconds = mic.elapsedMs / 1000;
      return {
        mode: 'microphone',
        busy,
        sourceTitle: 'Live microphone',
        sourceDetail: `${formatKilohertz(mic.sampleRate)} kHz · monitoring muted`,
        durationText: 'Live',
        rmsText: `${linToDb(mic.latestRms).toFixed(1)} dB`,
        centroidText: '—',
        resolutionText: `${(mic.sampleRate / mic.fftSize).toFixed(1)} Hz`,
        nyquistText: String(mic.sampleRate / 2000),
        frameTimeText: '',
        spectrumModeText: 'LIVE · WEB AUDIO',
        frameCountText: `${mic.frames.length} live frames`,
        spectrogramEndText: `${elapsedSeconds.toFixed(1)} s history`,
        rangeStartText: 'Live input',
        rangeEndText: `${mic.fftSize} samples`,
        legendFloorText: String(display.floor),
        sliderMax: 0,
        sliderValue: 0,
        palette: display.palette,
        floor: display.floor,
      };
    }

    const source = this.source;
    const dataset = this.committed;
    const rate = dataset?.sampleRate ?? source?.audio.sampleRate ?? 0;
    const range = this.viewport.range;
    const frames = dataset?.analysis.frames ?? [];
    const frame = frames[this.frameIndex];
    const duration = dataset?.analysis.duration ?? source?.audio.getDuration() ?? 0;
    const meanCentroid =
      frames.length > 0 ? frames.reduce((sum, item) => sum + item.centroid, 0) / frames.length : 0;

    return {
      mode: 'recording',
      busy,
      sourceTitle: source?.name ?? '',
      sourceDetail: source
        ? `${source.kind === 'synthetic' ? 'Synthetic signal' : 'Local file'} · ${
            source.audio.sampleRate / 1000
          } kHz · ${
            source.audio.numChannels === 1 ? 'mono' : `${source.audio.numChannels} channels`
          }${dataset?.resampled ? ` · resampled to ${rate / 1000} kHz` : ''}`
        : '',
      durationText: duration > 0 ? `${duration.toFixed(2)} s` : '—',
      rmsText: dataset ? `${linToDb(rms(dataset.samples)).toFixed(1)} dB` : '—',
      centroidText: frames.length > 0 ? `${(meanCentroid / 1000).toFixed(2)} kHz` : '—',
      resolutionText: dataset
        ? `${(rate / dataset.params.fftSize).toFixed(1)} Hz`
        : source
          ? `${(rate / this.params.fftSize).toFixed(1)} Hz`
          : '—',
      nyquistText: rate > 0 ? String(rate / 2000) : '—',
      frameTimeText: `${(frame?.timeSeconds ?? 0).toFixed(3)} s`,
      spectrumModeText: `FRAME ${this.frameIndex + 1}`,
      frameCountText: `${frames.length} frames`,
      spectrogramEndText: duration > 0 ? `${duration.toFixed(2)} s` : '—',
      rangeStartText: rate > 0 ? `${(range.start / rate).toFixed(2)} s` : '0.00 s',
      rangeEndText: rate > 0 ? `${(range.end / rate).toFixed(2)} s` : '0.00 s',
      legendFloorText: String(display.floor),
      sliderMax: Math.max(0, frames.length - 1),
      sliderValue: this.frameIndex,
      palette: display.palette,
      floor: display.floor,
    };
  }

  inspect(): WorkbenchInspection {
    const d = this.committed;
    return {
      disposed: this.disposed,
      mode: this.mode,
      busy: this.isBusy,
      source: this.source
        ? {
            id: this.source.id,
            name: this.source.name,
            kind: this.source.kind,
            sampleRate: this.source.audio.sampleRate,
            numSamples: this.source.audio.numSamples,
            rateCacheSize: this.source.rateCache.size,
          }
        : null,
      params: { ...this.params },
      display: { ...this.display },
      frameIndex: this.frameIndex,
      range: this.viewport.range,
      viewportLength: this.viewport.length,
      committed: d
        ? {
            sourceId: d.sourceId,
            commitSeq: d.commitSeq,
            params: { ...d.params },
            sampleRate: d.sampleRate,
            samplesLength: d.samples.length,
            pyramidLevels: d.pyramid.levels.length,
            frames: d.analysis.frames.length,
            fftSize: d.analysis.fftSize,
            window: d.analysis.window,
            bins: d.analysis.frequencies.length,
            firstFrameBins: d.analysis.frames[0]?.decibels.length ?? 0,
          }
        : null,
      microphone:
        this.mode === 'microphone'
          ? {
              frames: this.micFrames.length,
              historyLimit: MIC_HISTORY_LIMIT,
              sampleRate: this.micSampleRate,
            }
          : null,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.desired = null;
    this.activeJob = null;
    this.committed = null;
    this.resetMicrophoneState();
    this.source?.rateCache.clear();
    this.source = null;
    this.listeners.clear();
    this.renderer.dispose?.();
  }
}
