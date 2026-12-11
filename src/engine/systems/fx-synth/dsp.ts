/**
 * Procedural audio DSP primitives: PRNG, FNV hash, biquad filters, envelopes,
 * mixing, saturation, noise bursts, frequency sweeps, modal partial rings,
 * grain clouds, loop crossfading, and tonal voices.
 */

export type Rand = () => number;
export type FreqCurve = (frac: number) => number;
export type SoundGenerator = Generator<unknown, Float32Array | readonly Float32Array[], unknown>;

export interface NoiseOpts {
  hpFreq?: number;
  lpFreq?: number;
  bpFreq?: number;
  q?: number;
  att?: number;
}

export interface GrainOpts {
  from?: number;
  fall?: number;
  minLen?: number;
  maxLen?: number;
  ampFall?: number;
  hpFreq?: number;
  lpFreq?: number;
  bpFreq?: number;
  q?: number;
}

export const TAU = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function roundTo(value: number, scale: number): number {
  return Math.round(value * scale) / scale;
}

/** Deterministic Mulberry32 PRNG. */
export function createRng(seed: number): Rand {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 1_831_565_813) | 0;
    let h = Math.imul(state ^ (state >>> 15), 1 | state);
    h = (h + Math.imul(h ^ (h >>> 7), 61 | h)) ^ h;
    return ((h ^ (h >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** 32-bit FNV-1a string hash. */
export function hashName(str: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

export function allocSamples(sampleRate: number, dur: number): Float32Array {
  return new Float32Array(Math.max(1, Math.round(sampleRate * dur)));
}

export function randRange(rand: Rand, min: number, max: number): number {
  return min + (max - min) * rand();
}

export function midiToFreq(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

export function noiseBuffer(sampleRate: number, dur: number, rand: Rand): Float32Array {
  const buf = allocSamples(sampleRate, dur);
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = rand() * 2 - 1;
  }
  return buf;
}

export type BiquadType = 'lp' | 'hp' | 'bp';

export function biquadCoeffs(
  type: BiquadType | string,
  freq: number,
  q: number,
  sampleRate: number,
): [number, number, number, number, number] {
  const omega = (TAU * Math.max(10, Math.min(freq, sampleRate * 0.47))) / sampleRate;
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const alpha = sinW / (2 * q);
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;

  let b0: number;
  let b1: number;
  let b2: number;
  if (type === 'lp') {
    b0 = (1 - cosW) / 2;
    b1 = 1 - cosW;
    b2 = b0;
  } else if (type === 'hp') {
    b0 = (1 + cosW) / 2;
    b1 = -(1 + cosW);
    b2 = b0;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

export function biquadFilter(
  buf: Float32Array,
  type: BiquadType | string,
  freq: number,
  q: number,
  sampleRate: number,
): Float32Array {
  const [b0, b1, b2, a1, a2] = biquadCoeffs(type, freq, q, sampleRate);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const input = buf[i] ?? 0;
    const output = b0 * input + z1;
    z1 = b1 * input - a1 * output + z2;
    z2 = b2 * input - a2 * output;
    buf[i] = output;
  }
  return buf;
}

let sweepZ1 = 0;
let sweepZ2 = 0;

/** Time-varying biquad filter with optional multi-pass warm-up (for seamless loops). */
export function biquadFilterSweep(
  buf: Float32Array,
  type: BiquadType | string,
  freq: FreqCurve,
  q: number | FreqCurve,
  sampleRate: number,
  passes = 1,
): Float32Array {
  const len = buf.length;
  for (let pass = 0; pass < passes; pass += 1) {
    let z1 = pass > 0 ? sweepZ1 : 0;
    let z2 = pass > 0 ? sweepZ2 : 0;
    let coeffs: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    const write = pass === passes - 1;
    for (let i = 0; i < len; i += 1) {
      if ((i & 31) === 0) {
        const frac = i / len;
        coeffs = biquadCoeffs(type, freq(frac), typeof q === 'function' ? q(frac) : q, sampleRate);
      }
      const input = buf[i] ?? 0;
      const output = coeffs[0] * input + z1;
      z1 = coeffs[1] * input - coeffs[3] * output + z2;
      z2 = coeffs[2] * input - coeffs[4] * output;
      if (write) {
        buf[i] = output;
      }
    }
    sweepZ1 = z1;
    sweepZ2 = z2;
  }
  return buf;
}

export function expoCurve(from: number, to: number, power = 1): FreqCurve {
  return (t: number): number => from * Math.pow(to / from, t ** power);
}

export function applyEnvelope(
  buf: Float32Array,
  sampleRate: number,
  envFn: (t: number) => number,
): Float32Array {
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = (buf[i] ?? 0) * envFn(i / sampleRate);
  }
  return buf;
}

export function decayEnvelope(decay: number, attack = 0): (t: number) => number {
  if (attack > 0) {
    return (t: number): number => (1 - Math.exp(-t / attack)) * Math.exp(-t / decay);
  }
  return (t: number): number => Math.exp(-t / decay);
}

export function mixAt(
  dst: Float32Array,
  src: Float32Array,
  offsetSec: number,
  gain: number,
  sampleRate: number,
): Float32Array {
  const offset = Math.round(offsetSec * sampleRate);
  const end = Math.min(src.length, dst.length - offset);
  for (let i = Math.max(0, -offset); i < end; i += 1) {
    dst[offset + i] = (dst[offset + i] ?? 0) + (src[i] ?? 0) * gain;
  }
  return dst;
}

export function mixCircular(
  dst: Float32Array,
  src: Float32Array,
  offsetSec: number,
  gain: number,
  sampleRate: number,
): Float32Array {
  const len = dst.length;
  let pos = Math.round(offsetSec * sampleRate) % len;
  if (pos < 0) pos += len;
  for (let i = 0; i < src.length; i += 1) {
    dst[pos] = (dst[pos] ?? 0) + (src[i] ?? 0) * gain;
    pos += 1;
    if (pos >= len) pos = 0;
  }
  return dst;
}

export function peakAbs(buf: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const mag = Math.abs(buf[i] ?? 0);
    if (mag > peak) peak = mag;
  }
  return peak;
}

export function scaleBuffer(buf: Float32Array, scale: number): Float32Array {
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = (buf[i] ?? 0) * scale;
  }
  return buf;
}

export function tanhLimit(buf: Float32Array, drive: number): Float32Array {
  const norm = 1 / Math.tanh(drive);
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = Math.tanh((buf[i] ?? 0) * drive) * norm;
  }
  return buf;
}

export function fadeEdges(
  buf: Float32Array,
  sampleRate: number,
  fadeIn: number,
  fadeOut: number,
): Float32Array {
  const inLen = Math.min(buf.length >> 1, Math.round(fadeIn * sampleRate));
  const outLen = Math.min(buf.length >> 1, Math.round(fadeOut * sampleRate));
  for (let i = 0; i < inLen; i += 1) {
    buf[i] = (buf[i] ?? 0) * (i / inLen);
  }
  for (let i = 0; i < outLen; i += 1) {
    const gain = i / outLen;
    const idx = buf.length - 1 - i;
    buf[idx] = (buf[idx] ?? 0) * gain * gain;
  }
  return buf;
}

export function noiseBurst(
  sampleRate: number,
  rand: Rand,
  dur: number,
  decay: number,
  opts: NoiseOpts = {},
): Float32Array {
  const buf = noiseBuffer(sampleRate, dur, rand);
  if (opts.hpFreq) biquadFilter(buf, 'hp', opts.hpFreq, Math.SQRT1_2, sampleRate);
  if (opts.lpFreq) biquadFilter(buf, 'lp', opts.lpFreq, Math.SQRT1_2, sampleRate);
  if (opts.bpFreq) biquadFilter(buf, 'bp', opts.bpFreq, opts.q || 1, sampleRate);
  applyEnvelope(buf, sampleRate, decayEnvelope(decay, opts.att || 0));
  const peak = peakAbs(buf);
  return peak > 0 ? scaleBuffer(buf, 1 / peak) : buf;
}

export function chirpTone(
  sampleRate: number,
  dur: number,
  fStart: number,
  fEnd: number,
  sweepTau: number,
  ampTau: number,
  att = 6e-4,
): Float32Array {
  const out = allocSamples(sampleRate, dur);
  let phase = 0;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    phase += (TAU * (fEnd + (fStart - fEnd) * Math.exp(-t / sweepTau))) / sampleRate;
    out[i] = Math.sin(phase) * Math.exp(-t / ampTau) * (1 - Math.exp(-t / att));
  }
  return out;
}

export function sweepTone(
  sampleRate: number,
  dur: number,
  fStart: number,
  fEnd: number,
  windowed = true,
): Float32Array {
  const out = allocSamples(sampleRate, dur);
  let phase = 0;
  const len = out.length;
  for (let i = 0; i < len; i += 1) {
    const frac = i / len;
    phase += (TAU * fStart * (fEnd / fStart) ** frac) / sampleRate;
    out[i] = Math.sin(phase) * (windowed ? Math.sin(Math.PI * frac) : 1);
  }
  return out;
}

export function partialRing(
  sampleRate: number,
  dur: number,
  partials: Iterable<readonly [number, number, number]>,
  phaseRand: Rand | null = null,
): Float32Array {
  const out = allocSamples(sampleRate, dur);
  for (const [partialFreq, partialDecay, partialGain] of partials) {
    if (partialFreq > sampleRate * 0.46) continue;
    const omega = (TAU * partialFreq) / sampleRate;
    const phase = phaseRand ? phaseRand() * TAU : 0;
    const decayPerSample = Math.exp(-1 / (partialDecay * sampleRate));
    let amp = partialGain;
    for (let i = 0; i < out.length; i += 1) {
      out[i] = (out[i] ?? 0) + Math.sin(omega * i + phase) * amp;
      amp *= decayPerSample;
      if (amp < 1e-5) break;
    }
  }
  const rampLen = Math.min(out.length, Math.round(4e-4 * sampleRate));
  for (let i = 0; i < rampLen; i += 1) {
    out[i] = (out[i] ?? 0) * (i / rampLen);
  }
  return out;
}

export function grainCloud(
  sampleRate: number,
  rand: Rand,
  dur: number,
  count: number,
  opts: GrainOpts = {},
): Float32Array {
  const out = allocSamples(sampleRate, dur);
  const start = opts.from || 0;
  const fall = opts.fall || 1;
  for (let g = 0; g < count; g += 1) {
    const grainTime = start + (dur - start - 0.02) * rand() ** fall;
    const grainStart = Math.round(grainTime * sampleRate);
    const grainLen = Math.round(
      randRange(rand, opts.minLen || 0.001, opts.maxLen || 0.004) * sampleRate,
    );
    const grainAmp =
      randRange(rand, 0.2, 1) * (opts.ampFall ? Math.exp(-grainTime / opts.ampFall) : 1);
    for (let i = 0; i < grainLen && grainStart + i < out.length; i += 1) {
      out[grainStart + i] =
        (out[grainStart + i] ?? 0) + (rand() * 2 - 1) * grainAmp * Math.exp((-4 * i) / grainLen);
    }
  }
  if (opts.hpFreq) biquadFilter(out, 'hp', opts.hpFreq, Math.SQRT1_2, sampleRate);
  if (opts.lpFreq) biquadFilter(out, 'lp', opts.lpFreq, Math.SQRT1_2, sampleRate);
  if (opts.bpFreq) biquadFilter(out, 'bp', opts.bpFreq, opts.q || 1, sampleRate);
  return out;
}

export function crossfadeTrim(
  buf: Float32Array,
  keepLen: number,
  equalPower: boolean,
): Float32Array {
  const tailLen = buf.length - keepLen;
  const out = new Float32Array(keepLen);
  out.set(buf.subarray(0, keepLen));
  for (let i = 0; i < tailLen; i += 1) {
    const frac = (i + 0.5) / tailLen;
    const headGain = equalPower ? Math.sin((frac * Math.PI) / 2) : frac;
    const tailGain = equalPower ? Math.cos((frac * Math.PI) / 2) : 1 - frac;
    out[i] = (buf[i] ?? 0) * headGain + (buf[keepLen + i] ?? 0) * tailGain;
  }
  return out;
}

export function processNoiseTail(
  sampleRate: number,
  dur: number,
  rand: Rand,
  process: (buf: Float32Array) => void,
  pad = 0.4,
): Float32Array {
  const buf = noiseBuffer(sampleRate, dur + pad, rand);
  process(buf);
  return crossfadeTrim(buf, Math.round(sampleRate * dur), true);
}

export function mixWeighted(
  len: number,
  ...layers: ReadonlyArray<readonly [Float32Array, number]>
): Float32Array {
  const out = new Float32Array(len);
  for (const [layerSamples, layerWeight] of layers) {
    for (let i = 0; i < Math.min(len, layerSamples.length); i += 1) {
      out[i] = (out[i] ?? 0) + (layerSamples[i] ?? 0) * layerWeight;
    }
  }
  return out;
}

/** Modulated bandpass noise used for metallic slide / mechanical friction. */
export function scrapeNoise(
  sampleRate: number,
  rand: Rand,
  dur: number,
  fStart: number,
  fEnd: number,
  modRate: number,
): Float32Array {
  const noise = noiseBuffer(sampleRate, dur, rand);
  biquadFilterSweep(noise, 'bp', expoCurve(fStart, fEnd), 1.6, sampleRate);
  let amp = 0.5;
  let target = 0.5;
  const step = Math.round(sampleRate / modRate);
  for (let i = 0; i < noise.length; i += 1) {
    if (i % step === 0) {
      target = 0.25 + rand() * 0.75;
    }
    amp += (target - amp) * 0.02;
    const frac = i / noise.length;
    noise[i] = (noise[i] ?? 0) * (amp * Math.sin(Math.PI * frac ** 0.7));
  }
  return noise;
}

/** Water splash primitive shared by water footsteps and water impacts. */
export function waterSplash(
  sampleRate: number,
  rand: Rand,
  dur: number,
  scale: number,
): Float32Array {
  const out = allocSamples(sampleRate, dur);
  const noise = noiseBuffer(sampleRate, dur * 0.9, rand);
  biquadFilterSweep(noise, 'bp', expoCurve(1_500, 520), 0.8, sampleRate);
  mixAt(
    out,
    applyEnvelope(noise, sampleRate, decayEnvelope(0.085 * scale, 0.007)),
    0,
    0.9,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, dur * 0.8, 0.07 * scale, { hpFreq: 3e3, att: 0.012 }),
    0.01,
    0.25,
    sampleRate,
  );
  const chirpCount = Math.round(5 * scale);
  for (let i = 0; i < chirpCount; i += 1) {
    const startFreq = randRange(rand, 500, 1_700);
    mixAt(
      out,
      sweepTone(
        sampleRate,
        randRange(rand, 0.008, 0.02),
        startFreq,
        startFreq * randRange(rand, 1.3, 1.9),
      ),
      randRange(rand, 0.03, dur * 0.6),
      randRange(rand, 0.1, 0.3),
      sampleRate,
    );
  }
  return out;
}

/** Three-voice detuned sawtooth pad voice. */
export function sawPadVoice(
  sampleRate: number,
  freq: number,
  attDur: number,
  relDur: number,
  attTau: number,
  detune: number,
  rand: Rand,
): Float32Array {
  const len = Math.round((attDur + relDur) * sampleRate);
  const out = new Float32Array(len);
  const phases = [rand(), rand(), rand()];
  const ratios = [1 - detune, 1, 1 + detune * 1.1];
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    let sum = 0;
    for (let voice = 0; voice < 3; voice += 1) {
      let phase = phases[voice] ?? 0;
      phase += (freq * (ratios[voice] ?? 1)) / sampleRate;
      phase -= Math.floor(phase);
      phases[voice] = phase;
      sum += 2 * phase - 1;
    }
    const env =
      t < attDur
        ? 1 - Math.exp(-t / attTau)
        : (1 - Math.exp(-attDur / attTau)) * Math.exp(-(t - attDur) / (relDur * 0.3));
    out[i] = sum * env * 0.33;
  }
  fadeEdges(out, sampleRate, 0, 0.1);
  return out;
}

/** Low-pass filtered saw+sub-square bass pluck voice. */
export function bassPluckVoice(sampleRate: number, freq: number, brightness: number): Float32Array {
  const len = Math.round(0.42 * sampleRate);
  const out = new Float32Array(len);
  let phaseA = 0;
  let phaseB = 0;
  let lp1 = 0;
  let lp2 = 0;
  let coeff = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    phaseA += freq / sampleRate;
    phaseA -= Math.floor(phaseA);
    phaseB += (freq * 0.5) / sampleRate;
    phaseB -= Math.floor(phaseB);
    const osc = 2 * phaseA - 1 + 0.4 * (phaseB < 0.5 ? 1 : -1);
    if ((i & 15) === 0) {
      coeff = 1 - Math.exp((-TAU * (300 + 2_600 * brightness * Math.exp(-t / 0.06))) / sampleRate);
    }
    lp1 += (osc - lp1) * coeff;
    lp2 += (lp1 - lp2) * coeff;
    out[i] = lp2 * Math.exp(-t / 0.1) * Math.min(1, i / 40);
  }
  return fadeEdges(out, sampleRate, 0, 0.03);
}

/** Dual-sawtooth vibrato brass voice with dynamic low-pass swell. */
export function brassVoice(sampleRate: number, freq: number, dur: number): Float32Array {
  const len = Math.round(dur * sampleRate);
  const out = new Float32Array(len);
  let phaseA = 0;
  let phaseB = 0;
  let z1 = 0;
  let z2 = 0;
  let coeffs: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const frac = i / len;
    const env = Math.pow(Math.sin(Math.PI * frac ** 0.8), 1.5);
    const vibrato = 1 + 0.004 * Math.sin(TAU * 5.1 * t) * Math.min(1, t);
    phaseA += (freq * vibrato) / sampleRate;
    phaseA -= Math.floor(phaseA);
    phaseB += (freq * 1.004 * vibrato) / sampleRate;
    phaseB -= Math.floor(phaseB);
    if ((i & 31) === 0) {
      coeffs = biquadCoeffs('lp', 240 + 1_700 * env * env, 1.1, sampleRate);
    }
    const saw = 2 * phaseA - 1 + (2 * phaseB - 1);
    const filtered = coeffs[0] * saw + z1;
    z1 = coeffs[1] * saw - coeffs[3] * filtered + z2;
    z2 = coeffs[2] * saw - coeffs[4] * filtered;
    out[i] = filtered * env * 0.5;
  }
  return out;
}

/** Harmonic bell / chime tone. */
export function bellTone(sampleRate: number, freq: number, dur: number): Float32Array {
  const out = partialRing(sampleRate, dur, [
    [freq, dur * 0.3, 1],
    [freq * 2.003, dur * 0.18, 0.4],
    [freq * 3.01, dur * 0.1, 0.18],
    [freq * 4.2, dur * 0.05, 0.1],
    [freq * 0.5, dur * 0.3, 0.25],
  ]);
  const rampLen = Math.round(0.006 * sampleRate);
  for (let i = 0; i < rampLen; i += 1) {
    out[i] = (out[i] ?? 0) * (i / rampLen);
  }
  return fadeEdges(out, sampleRate, 0, 0.2);
}
