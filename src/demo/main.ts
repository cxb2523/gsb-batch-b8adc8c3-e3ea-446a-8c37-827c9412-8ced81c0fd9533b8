import { serializeAnalysis, analysisToCsv } from '../io/analysis-export.js';
import { encodeWav } from '../io/wav.js';
import { loadAudioFile } from './file-loader.js';
import { AudioBuffer } from '../core/buffer.js';
import type { WindowType } from '../core/window.js';
import {
  CanvasWorkbenchRenderer,
  WorkbenchController,
  AudioSession,
  type PaletteName,
  type SessionState,
  type WorkbenchChrome,
} from '../browser/index.js';
import { createSignal, SIGNAL_LABELS, type SignalName } from './signals.js';
import { element, setText, download } from './dom.js';

const session = new AudioSession();
let currentAudio: AudioBuffer = createSignal('harmonics');
let currentName = SIGNAL_LABELS.harmonics;
let loadGeneration = 0;

const wave = element<HTMLCanvasElement>('waveform'),
  spectrum = element<HTMLCanvasElement>('spectrum'),
  spectrogram = element<HTMLCanvasElement>('spectrogram');
const select = (id: string): string => element<HTMLSelectElement>(id).value;

const PALETTE_GRADIENTS: Record<PaletteName, string> = {
  ocean: 'linear-gradient(90deg,#123456,#10879d,#ecffe3)',
  ember: 'linear-gradient(90deg,#0d0a1d,#be344d,#fff8cc)',
  mono: 'linear-gradient(90deg,#000,#fff)',
};

function status(message: string, error = false): void {
  setText('status', message);
  element('status').classList.toggle('error', error);
}

function readParams() {
  return {
    fftSize: Number(select('fft-size')),
    window: select('window') as WindowType,
    resampleTarget: Number(select('resample-target')),
  };
}
function readDisplay() {
  return {
    floor: Number(select('db-floor')),
    palette: select('palette') as PaletteName,
    frequencyScale: select('frequency-scale') as 'linear' | 'log',
  };
}

// ---------------------------------------------------------------------------
// One controller owns the coherent frame dataset and all paint scheduling.
// ---------------------------------------------------------------------------
const renderer = new CanvasWorkbenchRenderer({
  waveform: wave,
  spectrum,
  spectrogram,
});
const controller = new WorkbenchController({
  renderer,
  params: readParams(),
  display: readDisplay(),
  onError: (error) => {
    paramUpdatePending = false;
    status(error instanceof Error ? error.message : 'Analysis failed', true);
  },
});

// Apply the controller's chrome snapshot only when a DOM value actually
// changed, so high-frequency drag/pan updates stay cheap.
const chromeTextCache = new Map<string, string>();
function setChromeText(id: string, value: string): void {
  if (chromeTextCache.get(id) === value) return;
  chromeTextCache.set(id, value);
  setText(id, value);
}
let lastPalette: PaletteName | '' = '';
function applyChrome(chrome: WorkbenchChrome): void {
  setChromeText('source-title', chrome.sourceTitle);
  setChromeText('source-detail', chrome.sourceDetail);
  setChromeText('duration', chrome.durationText);
  setChromeText('rms', chrome.rmsText);
  setChromeText('centroid', chrome.centroidText);
  setChromeText('resolution', chrome.resolutionText);
  setChromeText('nyquist', chrome.nyquistText);
  setChromeText('frame-time', chrome.frameTimeText);
  setChromeText('spectrum-mode', chrome.spectrumModeText);
  setChromeText('range-start', chrome.rangeStartText);
  setChromeText('range-end', chrome.rangeEndText);
  setChromeText('legend-floor', chrome.legendFloorText);
  setChromeText('frame-count', chrome.frameCountText);
  setChromeText('spectrogram-end', chrome.spectrogramEndText);

  const slider = element<HTMLInputElement>('analysis-frame');
  if (Number(slider.max) !== chrome.sliderMax) slider.max = String(chrome.sliderMax);
  // Never overwrite the slider while the user's drag value already matches
  // the controller's frame; otherwise follow commits (spectrogram clicks,
  // parameter rebuilds with clamped frame).
  if (Number(slider.value) !== chrome.sliderValue) slider.value = String(chrome.sliderValue);
  if (lastPalette !== chrome.palette) {
    lastPalette = chrome.palette;
    const legend = document.querySelector<HTMLElement>('.color-key i');
    if (legend) legend.style.background = PALETTE_GRADIENTS[chrome.palette];
  }
}

let paramUpdatePending = false;
let previousBusy = false;
controller.subscribe((chrome) => {
  applyChrome(chrome);
  // A parameter build settling is the signal that the newest parameter set is
  // now the one on screen. Source loads announce their own status instead.
  if (previousBusy && !chrome.busy && paramUpdatePending) {
    paramUpdatePending = false;
    status('Analysis updated.');
  }
  previousBusy = chrome.busy;
});

// Inspection/verification hook used by the local acceptance probe and any
// automated browser verification of the workbench's consistency guarantees.
interface SonascopeDebugApi {
  controller: WorkbenchController;
  renderer: CanvasWorkbenchRenderer;
  inspect: () => ReturnType<WorkbenchController['inspect']>;
  settled: () => Promise<ReturnType<WorkbenchController['inspect']>>;
  /** Drive the real controls (and their DOM change handlers) in one burst. */
  applyControls: (patch: {
    fftSize?: number;
    window?: string;
    resampleTarget?: number;
    dbFloor?: number;
    palette?: string;
    frequencyScale?: string;
  }) => void;
  /** FNV-1a fingerprint plus simple coverage stats for a canvas. */
  fingerprint: (id: 'waveform' | 'spectrum' | 'spectrogram') => {
    hash: number;
    pixels: number;
    nonZero: number;
    meanLuma: number;
    distinctColors: number;
  };
  /** Load boundary-case recordings without needing a file picker. */
  loadEdgeSource: (kind: 'tiny' | 'silence' | 'empty') => void;
}

const sonascopeApi: SonascopeDebugApi = {
  controller,
  renderer,
  inspect: () => controller.inspect(),
  settled: async () => {
    await controller.whenIdle();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    return controller.inspect();
  },
  applyControls: (patch) => {
    const setSelect = (id: string, value: string | number | undefined): void => {
      if (value === undefined) return;
      const selectNode = element<HTMLSelectElement>(id);
      selectNode.value = String(value);
      selectNode.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setSelect('fft-size', patch.fftSize);
    setSelect('window', patch.window);
    setSelect('resample-target', patch.resampleTarget);
    setSelect('db-floor', patch.dbFloor);
    setSelect('palette', patch.palette);
    setSelect('frequency-scale', patch.frequencyScale);
  },
  fingerprint: (id) => {
    const canvas = element<HTMLCanvasElement>(id);
    const context = canvas.getContext('2d');
    if (!context) return { hash: 0, pixels: 0, nonZero: 0, meanLuma: 0, distinctColors: 0 };
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 0x811c9dc5;
    let lumaSum = 0;
    let nonZero = 0;
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const a = data[i + 3] ?? 0;
      hash = Math.imul(hash ^ r, 0x01000193);
      hash = Math.imul(hash ^ g, 0x01000193);
      hash = Math.imul(hash ^ b, 0x01000193);
      hash = Math.imul(hash ^ a, 0x01000193);
      const luma = (r + g + b) / 3;
      lumaSum += luma;
      if (luma > 2) nonZero++;
      if (colors.size < 8192) colors.add((r << 16) | (g << 8) | b);
    }
    const pixels = canvas.width * canvas.height;
    return {
      hash: hash >>> 0,
      pixels,
      nonZero,
      meanLuma: lumaSum / Math.max(1, pixels),
      distinctColors: colors.size,
    };
  },
  loadEdgeSource: (kind) => {
    if (kind === 'tiny') {
      openSource(
        new AudioBuffer(8000, 1, 8, [
          new Float32Array([0.4, -0.3, 0.2, -0.1, 0.05, -0.02, 0.01, 0]),
        ]),
        'Edge: 8 samples',
        'file',
      );
    } else if (kind === 'silence') {
      openSource(new AudioBuffer(8000, 1, 800, [new Float32Array(800)]), 'Edge: silence', 'file');
    } else {
      openSource(new AudioBuffer(8000, 1, 0), 'Edge: empty', 'file');
    }
  },
};
(globalThis as unknown as { __sonascope?: SonascopeDebugApi }).__sonascope = sonascopeApi;

function openSource(audio: AudioBuffer, name: string, kind: 'synthetic' | 'file'): void {
  currentAudio = audio;
  currentName = name;
  paramUpdatePending = false;
  controller.loadSource(audio, name, kind);
}

openSource(currentAudio, currentName, 'synthetic');
status('Ready to explore. Choose Play to listen.');

// ---------------------------------------------------------------------------
// Source selection
// ---------------------------------------------------------------------------
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-signal]'))
  button.addEventListener('click', () => {
    try {
      loadGeneration++;
      session.stop();
      element('microphone').classList.remove('active');
      const name = button.dataset.signal as SignalName;
      openSource(createSignal(name), SIGNAL_LABELS[name], 'synthetic');
      for (const peer of document.querySelectorAll<HTMLButtonElement>('[data-signal]')) {
        peer.classList.toggle('active', peer === button);
        peer.setAttribute('aria-pressed', String(peer === button));
      }
      status('Ready to explore. Choose Play to listen.');
    } catch (error) {
      status(error instanceof Error ? error.message : 'Could not load signal', true);
    }
  });

for (const id of ['fft-size', 'window', 'resample-target'])
  element(id).addEventListener('change', () => {
    try {
      paramUpdatePending = true;
      controller.updateParams(readParams());
      status('Updating analysis…');
    } catch (error) {
      paramUpdatePending = false;
      status(String(error), true);
    }
  });
for (const id of ['db-floor', 'palette', 'frequency-scale'])
  element(id).addEventListener('change', () => {
    controller.updateDisplay(readDisplay());
    setText('legend-floor', select('db-floor'));
  });

// ---------------------------------------------------------------------------
// Viewport navigation (waveform only; the spectrogram stays full-duration)
// ---------------------------------------------------------------------------
for (const [id, action] of [
  ['zoom-in', () => controller.zoom(2)],
  ['zoom-out', () => controller.zoom(0.5)],
  ['pan-left', () => controller.pan(-(controller.range.end - controller.range.start) / 4)],
  ['pan-right', () => controller.pan((controller.range.end - controller.range.start) / 4)],
  ['reset-view', () => controller.resetView()],
] as const)
  element(id).addEventListener('click', () => {
    action();
  });

wave.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    if (session.state === 'microphone') return;
    const rect = wave.getBoundingClientRect();
    controller.zoom(
      Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) / 200),
      Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    );
  },
  { passive: false },
);

let dragX: number | undefined;
wave.addEventListener('pointerdown', (event) => {
  if (session.state === 'microphone') return;
  dragX = event.clientX;
  wave.setPointerCapture(event.pointerId);
});
wave.addEventListener('pointermove', (event) => {
  if (dragX === undefined || session.state === 'microphone') return;
  controller.pan(
    ((dragX - event.clientX) / wave.getBoundingClientRect().width) *
      (controller.range.end - controller.range.start),
  );
  dragX = event.clientX;
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
  wave.addEventListener(event, () => {
    dragX = undefined;
  });

new ResizeObserver(() => {
  controller.requestRender();
}).observe(element('waveform').parentElement!);

// ---------------------------------------------------------------------------
// Local file loading (generation-guarded against stale decodes)
// ---------------------------------------------------------------------------
element<HTMLInputElement>('audio-file').addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0];
  if (!file) return;
  const generation = ++loadGeneration;
  status('Decoding audio locally…');
  try {
    const next = await loadAudioFile(file);
    if (generation !== loadGeneration) return;
    openSource(next, file.name, 'file');
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-signal]')) {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', 'false');
    }
    status('Recording loaded. Ready to explore.');
  } catch (error) {
    if (generation === loadGeneration)
      status(error instanceof Error ? error.message : 'Could not decode audio', true);
  } finally {
    input.value = '';
  }
});

// ---------------------------------------------------------------------------
// Transport / mode reconciliation. One throttled rAF loop updates the transport
// chrome and feeds the microphone live path; all painting is coalesced by the
// controller to a single rAF.
// ---------------------------------------------------------------------------
let previousState: string = 'idle';
function updateTransport(): void {
  const current = session.state;
  if (current !== previousState) {
    if (previousState === 'microphone' && current !== 'microphone') {
      element('microphone').classList.remove('active');
    }
    previousState = current;
  }
  for (const id of [
    'export-json',
    'export-csv',
    'export-wav',
    'fft-size',
    'window',
    'resample-target',
    'zoom-in',
    'zoom-out',
    'pan-left',
    'pan-right',
    'reset-view',
    'analysis-frame',
  ])
    (element(id) as HTMLButtonElement | HTMLSelectElement).disabled =
      session.state === 'microphone';
  element<HTMLButtonElement>('play').innerHTML =
    session.state === 'playing' ? 'Ⅱ <span>Pause</span>' : '▶ <span>Play</span>';
  element('play').setAttribute(
    'aria-label',
    session.state === 'playing' ? 'Pause audio' : 'Play audio',
  );
}

element('play').addEventListener('click', async () => {
  try {
    if (session.state === 'playing') await session.pause();
    else if (session.state === 'paused') await session.resume();
    else await session.play(currentAudio);
    updateTransport();
    status(session.state === 'playing' ? 'Playing selected recording.' : 'Playback paused.');
  } catch (error) {
    status(error instanceof Error ? error.message : 'Playback failed', true);
  }
});
element('stop').addEventListener('click', () => {
  session.stop();
  element('microphone').classList.remove('active');
  if (controller.currentMode === 'microphone') controller.exitMic();
  updateTransport();
  status('Stopped.');
});
element<HTMLInputElement>('volume').addEventListener('input', (event) =>
  session.setVolume(Number((event.target as HTMLInputElement).value)),
);
window.addEventListener('pagehide', () => {
  void session.close();
  controller.dispose();
});

let lastPaint = 0;
function frameLoop(time: number): void {
  if (session.state === 'closed') return;
  if (time - lastPaint >= 100) {
    lastPaint = time;
    updateTransport();
    if (session.state === 'microphone') {
      if (controller.currentMode !== 'microphone')
        controller.enterMic({ sampleRate: session.sampleRate ?? 48000, fftSize: 2048 });
      const bins = session.readSpectrum();
      const input = session.readTimeDomain();
      controller.pushMicTick({ time, timeDomain: input, spectrum: bins });
    } else if (controller.currentMode === 'microphone') {
      controller.exitMic();
    }
  }
  requestAnimationFrame(frameLoop);
}
requestAnimationFrame(frameLoop);

element('microphone').addEventListener('click', async () => {
  if (session.state === 'microphone') {
    session.stop();
    controller.exitMic();
    element('microphone').classList.remove('active');
    status('Microphone stopped. Selected recording restored.');
    return;
  }
  try {
    loadGeneration++;
    status('Waiting for microphone permission…');
    await session.microphone();
    // Read through SessionState to avoid control-flow narrowing from the
    // earlier `state === 'microphone'` early-return guard.
    if ((session.state as SessionState) !== 'microphone') return;
    controller.enterMic({ sampleRate: session.sampleRate ?? 48000, fftSize: 2048 });
    element('microphone').classList.add('active');
    status('Microphone active. Use Stop to release the device.');
  } catch (error) {
    status(error instanceof Error ? error.message : 'Microphone could not start', true);
  }
});

// ---------------------------------------------------------------------------
// Export and frame inspection
// ---------------------------------------------------------------------------
element('export-json').addEventListener('click', () => {
  const analysis = controller.analysis;
  if (!analysis) {
    status('Analysis is still preparing…', true);
    return;
  }
  download(
    new Blob([serializeAnalysis(analysis)], { type: 'application/json' }),
    'sonascope-analysis.json',
  );
});
element('export-csv').addEventListener('click', () => {
  const analysis = controller.analysis;
  if (!analysis) {
    status('Analysis is still preparing…', true);
    return;
  }
  download(
    new Blob([analysisToCsv(analysis)], { type: 'text/csv;charset=utf-8' }),
    'sonascope-features.csv',
  );
});
element('export-wav').addEventListener('click', () =>
  download(new Blob([encodeWav(currentAudio)], { type: 'audio/wav' }), 'sonascope-audio.wav'),
);
element('export-png').addEventListener('click', () =>
  spectrogram.toBlob((blob) => {
    if (blob) download(blob, 'sonascope-spectrogram.png');
    else status('Image export failed', true);
  }, 'image/png'),
);

element<HTMLInputElement>('analysis-frame').addEventListener('input', (event) => {
  controller.setFrame(Number((event.target as HTMLInputElement).value));
});

spectrogram.addEventListener('pointerdown', (event) => {
  if (session.state === 'microphone') return;
  const count = controller.analysisFrameCount;
  if (count === 0) return;
  const rect = spectrogram.getBoundingClientRect();
  const fraction = (event.clientX - rect.left) / rect.width;
  const index = Math.max(0, Math.min(count - 1, Math.floor(fraction * count)));
  controller.setFrame(index);
});
