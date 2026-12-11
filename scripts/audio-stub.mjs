// In-memory replacement for src/lib/audio.ts used only by the engine tests,
// so Tone.js and the WebAudio API are never touched. Records every call on
// globalThis.__audioCalls for audio/state parity assertions.
const calls = (globalThis.__audioCalls ??= []);

export const audioManager = {
  start: async () => {},
  isInitialized: () => true,
  playNote: (key) => calls.push({ action: 'play', key }),
  releaseNote: (key) => calls.push({ action: 'release', key }),
  releaseAll: () => calls.push({ action: 'releaseAll' }),
  setScale: () => {},
  setCustomScale: () => {},
};
