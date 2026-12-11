/**
 * Procedural sound-bank synth barrel.
 * Separated from visual FX (`createFx`) so audio can depend on synth without
 * pulling the particle/decal runtime. Implementation is split under `./fx-synth/`.
 */
export {
  clamp as fxClamp,
  smoothstep as fxParamV,
  TAU as fxTau,
  createRng as fxRng,
  hashName as fxHash,
  noiseBuffer as fxNoiseBuffer,
  biquadCoeffs as fxBiquadCoeffs,
  biquadFilter as fxBiquadFilter,
  biquadFilterSweep as fxBiquadFilterN,
  expoCurve as fxExpoCurve,
  applyEnvelope as fxApplyEnvelope,
  decayEnvelope as fxDecayEnvelope,
  mixAt as fxMixAt,
  mixCircular as fxMixCircular,
  peakAbs as fxPeakAbs,
  scaleBuffer as fxScaleBuffer,
  tanhLimit as fxTanhLimit,
  fadeEdges as fxFadeEdges,
  noiseBurst as fxNoiseBurst,
  chirpTone as fxChirpTone,
  sweepTone as fxSweepTone,
  partialRing as fxPartialRing,
  grainCloud as fxGrainCloud,
  crossfadeTrim as fxCrossfadeTrim,
  processNoiseTail as fxProcessNoiseTail,
  mixWeighted as fxMixWeighted,
} from './fx-synth/dsp';
export {
  genRifleShot as fxGenRifleShot,
  genRifleTailOut as fxGenRifleTailOut,
  genRifleDry as fxGenRifleDry,
  genReloadMagout as fxGenReloadMagout,
  genReloadMagin as fxGenReloadMagin,
  genReloadBolt as fxGenReloadBolt,
  genShellBounce as fxGenShellBounce,
  genWhiz as fxGenWhiz,
} from './fx-synth/weapons';
export {
  createSilentAudio as fxSetPos,
  createSilentAudio as fxNone,
  fxBusDry,
  fxBusMusic,
  fxBusWorld,
  fxEventAliases,
  fxImageCache,
  fxNormalizeClip,
  fxRenderSound,
  fxRenderSoundAsync,
  fxSoundBank,
  fxTime,
  SAMPLE_RATE_DRY as fxSampleRateDry,
  SAMPLE_RATE_UI as fxSampleRateUi,
  SAMPLE_RATE_WORLD as fxSampleRateWorld,
  type ClipSource,
  type RenderedClip,
  type SoundSpec,
} from './fx-synth/bank';
export { MUSIC_CONFIG as fxMusic } from './fx-synth/music';
