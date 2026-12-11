/**
 * Player locomotion (footsteps, land, jump, hurt, tinnitus) and bullet impact / ricochet generators.
 */
import {
  allocSamples,
  applyEnvelope,
  biquadFilter,
  biquadFilterSweep,
  chirpTone,
  decayEnvelope,
  grainCloud,
  mixAt,
  noiseBuffer,
  noiseBurst,
  partialRing,
  randRange,
  sweepTone,
  tanhLimit,
  TAU,
  waterSplash,
  type Rand,
} from './dsp';

const STEP_CONCRETE_PITCH = [1, 1.07, 0.94, 1.03] as const;
const STEP_METAL_PITCH = [1, 1.08, 0.92] as const;
const IMPACT_METAL_FREQ = [640, 880, 745] as const;
const IMPACT_CONCRETE_PITCH = [1, 1.1, 0.9] as const;
const IMPACT_ENEMY_PITCH = [1, 1.12, 0.9] as const;
const RICOCHET_START = [3_300, 2_700, 3_900] as const;
const RICOCHET_END = [820, 1_100, 700] as const;
const METAL_MODAL_RATIOS = [1, 1.58, 2.24, 2.92, 3.71, 4.93, 6.31, 8.1] as const;

export function genStepConcrete(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.3);
  const pitch = STEP_CONCRETE_PITCH[variant & 3] ?? 1;

  mixAt(
    out,
    chirpTone(sampleRate, 0.06, 112 * pitch, 58 * pitch, 0.018, 0.02, 0.002),
    0,
    0.75,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.06, 0.016, { lpFreq: 720 * pitch }),
    0,
    0.9,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.1, 0.028, { bpFreq: 2_500 * pitch, q: 0.7, att: 0.004 }),
    0.012,
    0.22,
    sampleRate,
  );
  const grit = noiseBurst(sampleRate, rand, 0.2, 0.05, { hpFreq: 3_800, att: 0.01 });
  let gain = 1;
  for (let i = 0; i < grit.length; i += 1) {
    if (i % 70 === 0) {
      gain = 0.3 + rand() * 0.7;
    }
    grit[i] = (grit[i] ?? 0) * gain;
  }
  mixAt(out, grit, 0.02, 0.16, sampleRate);
  return out;
}

export function genStepWater(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = waterSplash(sampleRate, rand, 0.46, 1 + variant * 0.08);
  mixAt(out, chirpTone(sampleRate, 0.06, 100, 55, 0.02, 0.02, 0.002), 0, 0.5, sampleRate);
  return out;
}

export function genStepMetal(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.38);
  const pitch = STEP_METAL_PITCH[variant % 3] ?? 1;
  mixAt(out, chirpTone(sampleRate, 0.06, 120, 62, 0.018, 0.02, 0.002), 0, 0.6, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.04, 0.008, { lpFreq: 2_400 }), 0, 0.6, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.36,
      [
        [178 * pitch, 0.09, 1],
        [412 * pitch, 0.075, 0.8],
        [733 * pitch, 0.06, 0.55],
        [1_214 * pitch, 0.045, 0.4],
        [1_958 * pitch, 0.03, 0.3],
        [3_130 * pitch, 0.016, 0.18],
      ],
      rand,
    ),
    0.001,
    0.3,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.08, 0.02, { bpFreq: 3e3, q: 0.8, att: 0.003 }),
    0.01,
    0.1,
    sampleRate,
  );
  return out;
}

export function genLand(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.45);
  mixAt(out, chirpTone(sampleRate, 0.14, 124, 44, 0.03, 0.045, 0.002), 0, 1, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.14, 0.035, { lpFreq: 520 }), 0, 1, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.2, 0.06, { bpFreq: 1_500, q: 0.7, att: 0.01 }),
    0.01,
    0.16,
    sampleRate,
  );
  for (const offset of [0.022, 0.05, 0.088]) {
    mixAt(
      out,
      noiseBurst(sampleRate, rand, 0.012, 0.003, { bpFreq: randRange(rand, 2_200, 4_200), q: 2 }),
      offset,
      randRange(rand, 0.1, 0.22),
      sampleRate,
    );
  }
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.2, 0.05, { hpFreq: 3_500, att: 0.01 }),
    0.015,
    0.1,
    sampleRate,
  );
  return tanhLimit(out, 1.2);
}

export function genJump(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.26);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.2, 0.05, { bpFreq: 900, q: 0.7, att: 0.02 }),
    0,
    0.6,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.1, 0.025, { bpFreq: 2_600, q: 0.8, att: 0.004 }),
    0.005,
    0.35,
    sampleRate,
  );
  mixAt(out, chirpTone(sampleRate, 0.05, 95, 60, 0.02, 0.018, 0.003), 0, 0.4, sampleRate);
  return out;
}

export function genHurt(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.5);
  mixAt(out, chirpTone(sampleRate, 0.25, 92, 38, 0.04, 0.06, 0.0015), 0, 1.1, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.2, 0.04, { lpFreq: 320 }), 0, 1.2, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.06, 0.01, { bpFreq: 820, q: 1 }), 0, 0.55, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.03, 0.004, { hpFreq: 1_800, lpFreq: 5e3 }),
    0,
    0.2,
    sampleRate,
  );
  return tanhLimit(out, 1.6);
}

export function genEarRing(sampleRate: number): Float32Array {
  const out = allocSamples(sampleRate, 2.4);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    out[i] =
      (Math.sin(TAU * 3_150 * t) +
        0.7 * Math.sin(TAU * 4_013 * t + 1) +
        0.35 * Math.sin(TAU * 5_310 * t + 2)) *
      (1 - Math.exp(-t / 0.12)) *
      Math.exp(-t / 0.55);
  }
  return out;
}

export function genImpactMetal(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.5);
  const baseFreq = (IMPACT_METAL_FREQ[variant % 3] ?? 640) * randRange(rand, 0.97, 1.03);
  mixAt(out, noiseBurst(sampleRate, rand, 0.015, 0.003, { hpFreq: 1_500 }), 0, 1, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.04, 0.008, { lpFreq: 1_800 }), 0, 0.6, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.48,
      METAL_MODAL_RATIOS.map((ratio, idx): readonly [number, number, number] => [
        baseFreq * ratio,
        0.13 / (1 + idx * 0.55),
        1 / (1 + idx * 0.5),
      ]),
      rand,
    ),
    5e-4,
    0.42,
    sampleRate,
  );
  return out;
}

export function genImpactConcrete(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.36);
  const pitch = IMPACT_CONCRETE_PITCH[variant % 3] ?? 1;
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.06, 0.013, { lpFreq: 950 * pitch }),
    0,
    1.1,
    sampleRate,
  );
  mixAt(out, chirpTone(sampleRate, 0.05, 150 * pitch, 70, 0.012, 0.016), 0, 0.6, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.012, 0.002, { hpFreq: 2e3 }), 0, 0.6, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.12, 0.024, { bpFreq: 3_500 * pitch, q: 0.7 }),
    0.003,
    0.3,
    sampleRate,
  );
  mixAt(
    out,
    grainCloud(sampleRate, rand, 0.34, 16, { from: 0.03, fall: 1.8, hpFreq: 1_800, ampFall: 0.1 }),
    0,
    0.35,
    sampleRate,
  );
  return out;
}

export function genImpactWood(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.26);
  const pitch = variant ? 1.14 : 1;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.2,
      [
        [238 * pitch, 0.03, 1],
        [512 * pitch, 0.022, 0.8],
        [893 * pitch, 0.016, 0.6],
        [1_410 * pitch, 0.01, 0.4],
      ],
      rand,
    ),
    0,
    0.6,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.03, 0.006, { lpFreq: 2_100 }), 0, 0.8, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.01, 0.002, { hpFreq: 3e3 }), 0, 0.5, sampleRate);
  mixAt(
    out,
    grainCloud(sampleRate, rand, 0.2, 6, { from: 0.01, fall: 2, bpFreq: 2_600, q: 1.5 }),
    0,
    0.3,
    sampleRate,
  );
  return out;
}

export function genImpactWater(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = waterSplash(sampleRate, rand, 0.5, 0.8 + variant * 0.2);
  mixAt(out, sweepTone(sampleRate, 0.035, 420, 1_150), 0, 0.5, sampleRate);
  return out;
}

export function genImpactEnemy(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.3);
  const pitch = IMPACT_ENEMY_PITCH[variant % 3] ?? 1;
  mixAt(out, noiseBurst(sampleRate, rand, 0.03, 0.007, { hpFreq: 4e3 }), 0, 0.9, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [2_920 * pitch, 0.022, 1],
        [4_730 * pitch, 0.018, 0.8],
        [7_310 * pitch, 0.012, 0.6],
        [1_180 * pitch, 0.03, 0.5],
      ],
      rand,
    ),
    0,
    0.4,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.05, 0.012, { bpFreq: 320 * pitch, q: 1.5 }),
    0,
    0.9,
    sampleRate,
  );

  const burr = noiseBuffer(sampleRate, 0.06, rand);
  biquadFilter(burr, 'bp', 2_400, 1, sampleRate);
  for (let i = 0; i < burr.length; i += 1) {
    const t = i / sampleRate;
    const gate = Math.sin(TAU * 118 * t) > 0.2 ? 1 : 0.1;
    burr[i] = (burr[i] ?? 0) * (gate * Math.exp(-t / 0.02));
  }
  mixAt(out, burr, 0.004, 0.5, sampleRate);
  mixAt(
    out,
    grainCloud(sampleRate, rand, 0.28, 10, { from: 0.02, fall: 1.6, hpFreq: 5e3, ampFall: 0.08 }),
    0,
    0.3,
    sampleRate,
  );
  return out;
}

export function genImpactGlass(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.45);
  mixAt(out, noiseBurst(sampleRate, rand, 0.01, 0.002, { hpFreq: 2_500 }), 0, 1, sampleRate);
  for (let i = 0; i < 9; i += 1) {
    const freq = randRange(rand, 3_200, 9_500);
    mixAt(
      out,
      partialRing(
        sampleRate,
        0.1,
        [
          [freq, randRange(rand, 0.01, 0.03), 1],
          [freq * 1.47, 0.01, 0.5],
        ],
        rand,
      ),
      rand() ** 2 * 0.3,
      randRange(rand, 0.1, 0.35),
      sampleRate,
    );
  }
  return out;
}

export function genRicochet(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.75);
  const freqStart = RICOCHET_START[variant % 3] ?? 3_300;
  const freqEnd = RICOCHET_END[variant % 3] ?? 820;
  let phase = 0;
  const noise = noiseBuffer(sampleRate, 0.75, rand);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    const freq = freqEnd + (freqStart - freqEnd) * Math.exp(-t / 0.16);
    const wobble = 1 + 0.035 * Math.sin(TAU * (18 + 30 * t) * t);
    phase += (TAU * freq * wobble) / sampleRate;
    out[i] =
      (Math.sin(phase) + 0.3 * Math.sin(2 * phase)) *
      (1 - Math.exp(-t / 0.004)) *
      Math.exp(-t / 0.19);
  }
  biquadFilterSweep(
    noise,
    'bp',
    (frac: number): number => freqEnd + (freqStart - freqEnd) * Math.exp((-frac * 0.75) / 0.16),
    6,
    sampleRate,
  );
  mixAt(out, applyEnvelope(noise, sampleRate, decayEnvelope(0.15, 0.003)), 0, 1.6, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.01, 0.002, { hpFreq: 2_500 }), 0, 0.7, sampleRate);
  return out;
}
