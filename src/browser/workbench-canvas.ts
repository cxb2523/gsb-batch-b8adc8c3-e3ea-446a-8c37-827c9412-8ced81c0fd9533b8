// CanvasWorkbenchRenderer: draws a WorkbenchViewModel onto the three real
// workbench canvases. Every frame paints all three plots from the SAME
// committed dataset passed by the controller, so cross-view consistency is
// structural rather than coordinated by hand.
//
// The spectrogram is the expensive plot: its RGBA raster is cached by the
// exact data/parameter/style/size key and reused on zoom, frame selection and
// pan (none of which change the spectrogram data). Cache entries are bounded
// and cleared on source switch / dispose, keeping memory flat under repeated
// parameter toggles and recording changes.

import { drawSpectrum } from './spectrum.js';
import { drawWaveform } from './waveform.js';
import { prepareCanvas } from './canvas.js';
import { spectrogramPixels } from './spectrogram.js';
import type { PaletteName } from './palette.js';
import type {
  MicrophoneViewModel,
  RecordingViewModel,
  WorkbenchDisplay,
  WorkbenchRenderer,
} from './workbench.js';

export interface CanvasSize {
  width: number;
  height: number;
  pixelRatio: number;
}

export interface CanvasWorkbenchRendererOptions {
  /** Max cached spectrogram rasters (LRU). */
  spectrogramCacheEntries?: number;
  /** Override DOM measurement (tests / unusual layouts). */
  measure?: (canvas: HTMLCanvasElement) => CanvasSize;
}

interface SpectrogramCacheEntry {
  readonly key: string;
  readonly image: ImageData;
}

const MAX_CACHED_SPECTROGRAMS = 4;
const BACKGROUND = '#080f1d';
const SPECTRUM_COLOR = '#a89bff';

/**
 * Measure a canvas the same way the demo always has: CSS layout size clamped
 * to sane raster bounds, with a capped device pixel ratio.
 */
export function measureWorkbenchCanvas(canvas: HTMLCanvasElement): CanvasSize {
  const rect = canvas.getBoundingClientRect();
  return {
    width: Math.max(1, Math.min(2048, Math.round(rect.width))),
    height: Math.max(1, Math.min(1024, Math.round(rect.height))),
    pixelRatio: Math.min(1.5, globalThis.devicePixelRatio || 1),
  };
}

export class CanvasWorkbenchRenderer implements WorkbenchRenderer {
  private readonly waveformCanvas: HTMLCanvasElement;
  private readonly spectrumCanvas: HTMLCanvasElement;
  private readonly spectrogramCanvas: HTMLCanvasElement;
  private readonly measure: (canvas: HTMLCanvasElement) => CanvasSize;
  private readonly cacheLimit: number;
  private readonly spectrogramCache = new Map<string, SpectrogramCacheEntry>();

  constructor(
    canvases: {
      waveform: HTMLCanvasElement;
      spectrum: HTMLCanvasElement;
      spectrogram: HTMLCanvasElement;
    },
    options: CanvasWorkbenchRendererOptions = {},
  ) {
    this.waveformCanvas = canvases.waveform;
    this.spectrumCanvas = canvases.spectrum;
    this.spectrogramCanvas = canvases.spectrogram;
    this.measure = options.measure ?? measureWorkbenchCanvas;
    this.cacheLimit = options.spectrogramCacheEntries ?? MAX_CACHED_SPECTROGRAMS;
  }

  renderRecording(view: RecordingViewModel): void {
    const display = view.display;
    if (view.dataset) {
      const dataset = view.dataset;

      const waveSize = this.measure(this.waveformCanvas);
      drawWaveform(this.waveformCanvas, dataset.samples, {
        ...waveSize,
        range: view.range,
        pyramid: dataset.pyramid,
      });

      const spectrumSize = this.measure(this.spectrumCanvas);
      const frame = dataset.analysis.frames[view.frameIndex];
      drawSpectrum(this.spectrumCanvas, frame?.decibels ?? [], {
        ...spectrumSize,
        floor: display.floor,
        color: SPECTRUM_COLOR,
      });

      this.paintSpectrogram(
        this.spectrogramCanvas,
        dataset.analysis.frames.map((frameItem) => frameItem.decibels),
        display,
        `rec:${dataset.sourceId}:${dataset.params.fftSize}:${dataset.params.window}:${dataset.params.resampleTarget}`,
      );
    } else {
      this.paintAllBackgrounds(display);
    }
  }

  renderMicrophone(view: MicrophoneViewModel): void {
    const { mic, display } = view;

    const waveSize = this.measure(this.waveformCanvas);
    drawWaveform(this.waveformCanvas, mic.timeDomain, { ...waveSize });

    const spectrumSize = this.measure(this.spectrumCanvas);
    const latest = mic.frames[mic.frames.length - 1];
    drawSpectrum(this.spectrumCanvas, latest ?? new Float32Array(0), {
      ...spectrumSize,
      floor: display.floor,
      color: SPECTRUM_COLOR,
    });

    this.paintSpectrogram(
      this.spectrogramCanvas,
      mic.frames,
      display,
      `mic:${mic.sampleRate}:${mic.fftSize}`,
    );
  }

  clearCache(): void {
    this.spectrogramCache.clear();
  }

  dispose(): void {
    this.spectrogramCache.clear();
  }

  /** Number of retained spectrogram rasters (memory-budget inspection). */
  get spectrogramCacheSize(): number {
    return this.spectrogramCache.size;
  }

  private paintAllBackgrounds(display: WorkbenchDisplay): void {
    this.paintBackground(this.waveformCanvas, this.measure(this.waveformCanvas));
    this.paintBackground(this.spectrumCanvas, this.measure(this.spectrumCanvas));
    // The spectrogram heatmap fills every pixel itself with the palette floor
    // color; rasterizing an empty frame list gives that consistent surface.
    this.paintSpectrogram(this.spectrogramCanvas, [], display, 'rec:empty');
  }

  private paintBackground(canvas: HTMLCanvasElement, size: CanvasSize): void {
    const { context, width, height } = prepareCanvas(
      canvas,
      size.width,
      size.height,
      size.pixelRatio,
    );
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, width, height);
  }

  private paintSpectrogram(
    canvas: HTMLCanvasElement,
    frames: readonly ArrayLike<number>[],
    display: WorkbenchDisplay,
    dataKey: string,
  ): void {
    // Rasterize at CSS-logical resolution with pixelRatio 1: a spectrogram is
    // a heatmap whose own sampling grid is far coarser than device pixels, so
    // this caps each raster at ~2 MP and avoids multi-tens-of-MB allocations.
    const size = this.measure(canvas);
    const { context } = prepareCanvas(canvas, size.width, size.height, 1);
    const width = canvas.width;
    const height = canvas.height;
    const key = `${dataKey}|${width}x${height}|${display.floor}|${display.palette}:${display.frequencyScale}`;

    let entry = this.spectrogramCache.get(key);
    if (!entry || entry.key !== key) {
      const pixels = spectrogramPixels(frames, width, height, {
        floor: display.floor,
        palette: display.palette as PaletteName,
        frequencyScale: display.frequencyScale,
      });
      entry = { key, image: new ImageData(pixels, width, height) };
      this.spectrogramCache.set(key, entry);
      while (this.spectrogramCache.size > this.cacheLimit) {
        const oldestKey = this.spectrogramCache.keys().next();
        if (oldestKey.done || oldestKey.value === undefined) break;
        this.spectrogramCache.delete(oldestKey.value);
      }
    } else {
      // Refresh LRU order on hit.
      this.spectrogramCache.delete(key);
      this.spectrogramCache.set(key, entry);
    }
    context.putImageData(entry.image, 0, 0);
  }
}
