import { it, expect } from 'vitest';
import * as api from '../browser/index.js';
it('keeps the complete browser export contract explicit', () => {
  expect(Object.keys(api).sort()).toEqual([
    'AudioSession',
    'CanvasWorkbenchRenderer',
    'DEFAULT_WORKBENCH_DISPLAY',
    'DEFAULT_WORKBENCH_PARAMS',
    'MIC_HISTORY_LIMIT',
    'RATE_CACHE_LIMIT',
    'Viewport',
    'WorkbenchController',
    'buildWorkbenchDataset',
    'drawSpectrogram',
    'drawSpectrum',
    'drawWaveform',
    'makePalette',
    'measureWorkbenchCanvas',
    'normalizeDb',
    'prepareCanvas',
    'spectrogramPixels',
    'spectrumColumns',
    'waveformColumns',
  ]);
});
