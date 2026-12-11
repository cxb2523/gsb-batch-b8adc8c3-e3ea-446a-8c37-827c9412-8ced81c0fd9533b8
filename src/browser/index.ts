export { makePalette } from './palette.js';
export type { PaletteName } from './palette.js';
export { prepareCanvas, normalizeDb } from './canvas.js';
export type { CanvasSurface } from './canvas.js';
export { Viewport } from './viewport.js';
export type { ViewRange } from './viewport.js';
export { drawWaveform, waveformColumns } from './waveform.js';
export type { WaveformOptions, WaveformColumn } from './waveform.js';
export { drawSpectrum, spectrumColumns } from './spectrum.js';
export type { SpectrumOptions } from './spectrum.js';
export { drawSpectrogram, spectrogramPixels } from './spectrogram.js';
export type { SpectrogramOptions } from './spectrogram.js';
export { AudioSession } from './session.js';
export type { AudioSessionOptions, SessionState } from './session.js';
export {
  WorkbenchController,
  buildWorkbenchDataset,
  DEFAULT_WORKBENCH_PARAMS,
  DEFAULT_WORKBENCH_DISPLAY,
  MIC_HISTORY_LIMIT,
  RATE_CACHE_LIMIT,
} from './workbench.js';
export type {
  WorkbenchParams,
  WorkbenchDisplay,
  WorkbenchMode,
  SourceKind,
  WorkbenchSource,
  CommittedDataset,
  BuildRequest,
  MicLiveState,
  RecordingViewModel,
  MicrophoneViewModel,
  WorkbenchViewModel,
  WorkbenchRenderer,
  WorkbenchChrome,
  WorkbenchInspection,
  WorkbenchControllerOptions,
} from './workbench.js';
export { CanvasWorkbenchRenderer, measureWorkbenchCanvas } from './workbench-canvas.js';
export type { CanvasSize, CanvasWorkbenchRendererOptions } from './workbench-canvas.js';
