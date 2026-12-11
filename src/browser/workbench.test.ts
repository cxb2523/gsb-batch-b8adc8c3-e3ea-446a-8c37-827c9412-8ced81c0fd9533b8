import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioBuffer } from '../core/buffer.js';
import type { WindowType } from '../core/window.js';
import {
  WorkbenchController,
  buildWorkbenchDataset,
  MIC_HISTORY_LIMIT,
  type BuildRequest,
  type CommittedDataset,
  type MicrophoneViewModel,
  type RecordingViewModel,
  type WorkbenchChrome,
  type WorkbenchControllerOptions,
  type WorkbenchRenderer,
} from './workbench.js';
import { CanvasWorkbenchRenderer } from './workbench-canvas.js';

const macrotask = (ms = 5): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function sineBuffer(sampleRate = 8000, seconds = 1, amplitude = 0.5): AudioBuffer {
  const n = Math.round(sampleRate * seconds);
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = amplitude * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
  return new AudioBuffer(sampleRate, 1, n, [data]);
}

function silentBuffer(sampleRate = 8000, n = 800): AudioBuffer {
  return new AudioBuffer(sampleRate, 1, n, [new Float32Array(n)]);
}

interface FakeRenderer extends WorkbenchRenderer {
  recordings: RecordingViewModel[];
  microphones: MicrophoneViewModel[];
  clearCount: number;
  disposeCount: number;
}

function makeFakeRenderer(): FakeRenderer {
  const recordings: RecordingViewModel[] = [];
  const microphones: MicrophoneViewModel[] = [];
  const renderer: FakeRenderer = {
    recordings,
    microphones,
    clearCount: 0,
    disposeCount: 0,
    renderRecording: (view) => recordings.push(view),
    renderMicrophone: (view) => microphones.push(view),
    clearCache: () => {
      renderer.clearCount++;
    },
    dispose: () => {
      renderer.disposeCount++;
    },
  };
  return renderer;
}

interface MakeControllerOptions {
  buildDataset?: WorkbenchControllerOptions['buildDataset'];
  params?: WorkbenchControllerOptions['params'];
  display?: WorkbenchControllerOptions['display'];
}

/** Controller with synchronous frame paints and microtask build boundaries. */
function makeController(
  renderer: WorkbenchRenderer,
  options: MakeControllerOptions = {},
): WorkbenchController {
  return new WorkbenchController({
    renderer,
    scheduleFrame: (callback) => {
      callback();
      return 0;
    },
    yieldStage: () => Promise.resolve(),
    ...options,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WorkbenchController single-snapshot consistency', () => {
  it('commits one dataset that all three views share and exposes coherent chrome', async () => {
    const renderer = makeFakeRenderer();
    const controller = makeController(renderer);
    const audio = sineBuffer(8000, 1);
    controller.loadSource(audio, 'Test tone', 'synthetic');
    await controller.whenIdle();

    const inspection = controller.inspect();
    expect(inspection.committed).not.toBeNull();
    expect(inspection.committed?.frames).toBeGreaterThan(0);
    expect(inspection.committed?.sampleRate).toBe(8000);
    expect(inspection.committed?.window).toBe('hann');
    expect(inspection.source?.name).toBe('Test tone');

    const last = renderer.recordings.at(-1)!;
    expect(last.mode).toBe('recording');
    expect(last.dataset).not.toBeNull();
    // The exact same committed object backs waveform, spectrum and spectrogram.
    expect(last.dataset?.analysis.sampleRate).toBe(last.dataset?.sampleRate);
    expect(last.dataset?.analysis.window).toBe(last.dataset?.params.window);
    expect(last.dataset?.analysis.fftSize).toBe(last.dataset?.params.fftSize);
    expect(last.dataset?.pyramid.numSamples).toBe(last.dataset?.samples.length);
    expect(last.frameIndex).toBeGreaterThanOrEqual(0);
    expect(last.frameIndex).toBeLessThan(last.dataset!.analysis.frames.length);

    const captured: { current: WorkbenchChrome | null } = { current: null };
    const unsubscribe = controller.subscribe((c) => {
      captured.current = c;
    });
    expect(captured.current?.sourceTitle).toBe('Test tone');
    expect(captured.current?.durationText).toBe('1.00 s');
    expect(captured.current?.resolutionText).toBe('7.8 Hz');
    expect(captured.current?.nyquistText).toBe('4');
    expect(captured.current?.rangeStartText).toBe('0.00 s');
    expect(captured.current?.rangeEndText).toBe('1.00 s');
    expect(captured.current?.sliderMax).toBe(inspection.committed!.frames - 1);
    unsubscribe();
  });

  it('coalesces a synchronous burst of parameter changes to the last parameters with one build', async () => {
    const renderer = makeFakeRenderer();
    const build = vi.fn(buildWorkbenchDataset);
    const controller = makeController(renderer, { buildDataset: build });
    controller.loadSource(sineBuffer(8000, 1), 'A');
    const windows: WindowType[] = [
      'hann',
      'hamming',
      'blackman',
      'rectangular',
      'triangular',
      'bartlett',
    ];
    // All dispatches happen in one synchronous burst (like a scripted probe).
    for (const window of windows) controller.updateParams({ window });
    await controller.whenIdle();

    expect(build).toHaveBeenCalledTimes(1);
    expect(build.mock.calls[0]![0].params.window).toBe('bartlett');
    expect(controller.inspect().committed?.window).toBe('bartlett');
    const lastVm = renderer.recordings.at(-1)!;
    expect(lastVm.dataset?.params.window).toBe('bartlett');
    // No intermediate parameter set ever reached the renderer as a commit.
    const committedWindows = renderer.recordings
      .map((vm) => vm.dataset?.params.window ?? null)
      .filter((w): w is WindowType => w !== null);
    expect(committedWindows).toEqual(['bartlett']);
  });

  it('converges through a rapid sequence of separated changes in request order', async () => {
    const renderer = makeFakeRenderer();
    const controller = makeController(renderer);
    controller.loadSource(sineBuffer(48000, 1), 'A');
    await controller.whenIdle();

    const sequence: Array<{ fftSize?: number; window?: WindowType; resampleTarget?: number }> = [
      { window: 'hamming' },
      { fftSize: 256 },
      { window: 'blackman', fftSize: 2048 },
      { resampleTarget: 16000 },
      { window: 'rectangular', fftSize: 1024, resampleTarget: 8000 },
    ];
    for (const patch of sequence) {
      controller.updateParams(patch);
      await controller.whenIdle();
    }

    const inspect = controller.inspect();
    expect(inspect.params).toEqual({
      fftSize: 1024,
      window: 'rectangular',
      resampleTarget: 8000,
    });
    expect(inspect.committed?.params).toEqual(inspect.params);
    expect(inspect.committed?.sampleRate).toBe(8000);
    expect(inspect.committed?.samplesLength).toBe(8000);
    expect(inspect.committed?.frames).toBeGreaterThan(0);
    const lastVm = renderer.recordings.at(-1)!;
    expect(lastVm.dataset?.params).toEqual(inspect.params);
  });

  it('discards a stale async build that resolves after a newer parameter request', async () => {
    const renderer = makeFakeRenderer();
    const pending: Array<{
      request: BuildRequest;
      resolve: (dataset: CommittedDataset) => void;
    }> = [];
    const controller = makeController(renderer, {
      buildDataset: (request) =>
        new Promise<CommittedDataset>((resolve) => {
          pending.push({ request, resolve });
        }),
    });

    const audio = sineBuffer(8000, 1);
    controller.loadSource(audio, 'A');
    await macrotask();
    expect(pending).toHaveLength(1);

    // New window requested while the first (slow) generation is still running.
    controller.updateParams({ window: 'hamming' });
    await macrotask();
    expect(pending).toHaveLength(1); // serial pump waits for the old job

    // The old generation completes late — it must never commit or paint.
    pending[0]!.resolve(buildWorkbenchDataset(pending[0]!.request));
    await macrotask();
    expect(pending).toHaveLength(2); // the newest request now builds

    pending[1]!.resolve(buildWorkbenchDataset(pending[1]!.request));
    await macrotask();
    await controller.whenIdle();

    expect(controller.inspect().committed?.window).toBe('hamming');
    const committedWindows = renderer.recordings
      .map((vm) => vm.dataset?.params.window ?? null)
      .filter((w): w is WindowType => w !== null);
    expect(committedWindows).toEqual(['hamming']);
  });

  it('discards an in-flight build when the recording is switched and releases source caches', async () => {
    const renderer = makeFakeRenderer();
    const pending: Array<{
      request: BuildRequest;
      resolve: (dataset: CommittedDataset) => void;
    }> = [];
    const controller = makeController(renderer, {
      buildDataset: (request) =>
        new Promise<CommittedDataset>((resolve) => {
          pending.push({ request, resolve });
        }),
    });

    controller.loadSource(sineBuffer(8000, 1), 'Recording A');
    await macrotask();
    controller.loadSource(sineBuffer(44100, 1), 'Recording B');
    await macrotask();
    expect(renderer.clearCount).toBeGreaterThanOrEqual(2); // initial + switch

    // Late A result must be rejected by both cancellation token and source id.
    pending[0]!.resolve(buildWorkbenchDataset(pending[0]!.request));
    await macrotask();
    expect(pending).toHaveLength(2);

    pending[1]!.resolve(buildWorkbenchDataset(pending[1]!.request));
    await macrotask();
    await controller.whenIdle();

    const inspection = controller.inspect();
    expect(inspection.source?.name).toBe('Recording B');
    expect(inspection.committed?.sourceId).toBe(inspection.source?.id);
    expect(inspection.committed?.sampleRate).toBe(44100);
    const lastVm = renderer.recordings.at(-1)!;
    expect(lastVm.dataset?.sourceId).toBe(inspection.source?.id);

    // Switching again clears the B source's rate cache through loadSource;
    // dispose releases the controller and renderer resources.
    controller.dispose();
    expect(renderer.disposeCount).toBe(1);
    expect(controller.inspect().disposed).toBe(true);
    expect(() => controller.loadSource(sineBuffer(), 'After dispose')).not.toThrow();
  });
});

describe('WorkbenchController viewport and frame state', () => {
  it('preserves zoom across window/FFT changes but maps range across resampling', async () => {
    const renderer = makeFakeRenderer();
    const controller = makeController(renderer);
    controller.loadSource(sineBuffer(48000, 1), 'A');
    await controller.whenIdle();

    controller.zoom(10, 0.5);
    const zoomed = controller.range;
    const zoomWidth = zoomed.end - zoomed.start;
    expect(zoomWidth).toBeGreaterThan(0);
    expect(zoomWidth).toBeLessThan(48000);

    // Window change keeps sample count -> same viewport range object values.
    controller.updateParams({ window: 'blackman' });
    await controller.whenIdle();
    expect(controller.range).toEqual(zoomed);

    // Resample to 8 kHz: proportional mapping keeps the same visible span in
    // seconds and stays inside the new length.
    controller.updateParams({ resampleTarget: 8000 });
    await controller.whenIdle();
    const mapped = controller.range;
    expect(mapped.start).toBeGreaterThanOrEqual(0);
    expect(mapped.end).toBeLessThanOrEqual(8000);
    expect(mapped.end - mapped.start).toBeCloseTo((zoomWidth * 8000) / 48000, 5);

    controller.resetView();
    expect(controller.range).toEqual({ start: 0, end: 8000 });
  });

  it('clamps frame selection after rebuilds and serves empty-frame recordings safely', async () => {
    const renderer = makeFakeRenderer();
    const controller = makeController(renderer);

    // Empty recording: analysis has zero frames; frame selection stays valid.
    controller.loadSource(new AudioBuffer(8000, 1, 0), 'Empty');
    await controller.whenIdle();
    expect(controller.analysisFrameCount).toBe(0);
    controller.setFrame(999);
    expect(controller.currentFrameIndex).toBe(0);
    const emptyVm = renderer.recordings.at(-1)!;
    expect(emptyVm.dataset?.analysis.frames).toEqual([]);
    expect(emptyVm.frameIndex).toBe(0);

    // One-sample and pure-silence recordings must commit without throwing.
    controller.loadSource(new AudioBuffer(8000, 1, 1, [new Float32Array([0.25])]), 'One sample');
    await controller.whenIdle();
    expect(controller.analysisFrameCount).toBeGreaterThanOrEqual(1);
    controller.setFrame(10_000);
    expect(controller.currentFrameIndex).toBe(controller.analysisFrameCount - 1);

    controller.loadSource(silentBuffer(), 'Silence');
    await controller.whenIdle();
    const chrome = controller.subscribe((c) => {
      expect(c.rmsText).toBe('-120.0 dB');
      expect(c.frameCountText).toMatch(/^\d+ frames$/);
    });
    chrome();
  });
});

describe('WorkbenchController microphone mode', () => {
  it('keeps a bounded rolling history and restores the recording on exit', async () => {
    const renderer = makeFakeRenderer();
    const controller = makeController(renderer);
    controller.loadSource(sineBuffer(8000, 1), 'A');
    await controller.whenIdle();

    controller.enterMic({ sampleRate: 48000, fftSize: 2048 });
    for (let i = 0; i < MIC_HISTORY_LIMIT + 20; i++) {
      controller.pushMicTick({
        timeDomain: new Float32Array(2048).fill(0.01 * (i % 2 ? 1 : -1)),
        spectrum: new Float32Array(1024).fill(-30 - (i % 10)),
        time: 1000 + i * 100,
      });
    }
    const inspection = controller.inspect();
    expect(inspection.mode).toBe('microphone');
    expect(inspection.microphone?.frames).toBe(MIC_HISTORY_LIMIT);
    // One paint from enterMic plus one per throttled tick.
    expect(renderer.microphones.length).toBe(MIC_HISTORY_LIMIT + 20 + 1);

    // Ticks while not in mic mode are ignored.
    controller.exitMic();
    controller.pushMicTick({
      timeDomain: new Float32Array(1),
      spectrum: new Float32Array(1),
      time: 9999,
    });
    expect(controller.inspect().mode).toBe('recording');
    const restored = renderer.recordings.at(-1)!;
    expect(restored.mode).toBe('recording');
    expect(restored.dataset?.sourceId).toBe(controller.inspect().source?.id);
    const titleCapture: { current: string } = { current: '' };
    const unsubscribe = controller.subscribe((c) => {
      titleCapture.current = c.sourceTitle;
    });
    expect(titleCapture.current).toBe('A');
    unsubscribe();
  });
});

describe('CanvasWorkbenchRenderer DOM smoke', () => {
  it('paints all three canvases from one dataset and reuses the spectrogram cache', async () => {
    class FakeImageData {
      data: Uint8ClampedArray;
      width: number;
      height: number;
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    }
    vi.stubGlobal('ImageData', FakeImageData);

    let putImageDataCalls = 0;
    const ctx = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'putImageData') return () => putImageDataCalls++;
          return () => undefined;
        },
        set() {
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;

    const makeCanvas = (width: number, height: number) =>
      ({
        width: 0,
        height: 0,
        getContext: () => ctx,
        getBoundingClientRect: () =>
          ({ width, height, left: 0, top: 0, right: width, bottom: height }) as DOMRect,
      }) as unknown as HTMLCanvasElement;

    const waveform = makeCanvas(420, 140);
    const spectrum = makeCanvas(300, 200);
    const spectrogram = makeCanvas(560, 200);
    const renderer = new CanvasWorkbenchRenderer({ waveform, spectrum, spectrogram });

    const source = {
      id: 1,
      name: 't',
      kind: 'synthetic' as const,
      audio: sineBuffer(8000, 1),
      rateCache: new Map<number, Float32Array>(),
    };
    const dataset = buildWorkbenchDataset({
      source,
      params: { fftSize: 1024, window: 'hann', resampleTarget: 0 },
    });
    const vm: RecordingViewModel = {
      mode: 'recording',
      dataset,
      range: { start: 0, end: dataset.samples.length },
      frameIndex: 0,
      display: { floor: -100, palette: 'ocean', frequencyScale: 'log' },
    };
    expect(() => renderer.renderRecording(vm)).not.toThrow();
    expect(putImageDataCalls).toBe(1);
    expect(renderer.spectrogramCacheSize).toBe(1);

    // Same view again: cache hit, still one putImageData per paint.
    renderer.renderRecording(vm);
    expect(putImageDataCalls).toBe(2);
    expect(renderer.spectrogramCacheSize).toBe(1);

    // Style change produces a new raster entry; source switch clears all.
    renderer.renderRecording({ ...vm, display: { ...vm.display, palette: 'mono' } });
    expect(renderer.spectrogramCacheSize).toBe(2);
    renderer.clearCache();
    expect(renderer.spectrogramCacheSize).toBe(0);

    // Microphone view with a short history also paints without throwing.
    renderer.renderMicrophone({
      mode: 'microphone',
      display: vm.display,
      mic: {
        sampleRate: 48000,
        fftSize: 2048,
        timeDomain: new Float32Array(2048),
        frames: [new Float32Array(1024).fill(-40), new Float32Array(1024).fill(-20)],
        times: [0, 100],
        latestRms: 0.01,
        elapsedMs: 100,
      },
    });
    expect(putImageDataCalls).toBe(4);
    renderer.dispose();
    expect(renderer.spectrogramCacheSize).toBe(0);
  });
});
