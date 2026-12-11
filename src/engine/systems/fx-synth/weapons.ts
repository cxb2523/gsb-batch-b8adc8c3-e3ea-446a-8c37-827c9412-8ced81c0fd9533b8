/**
 * Weapon, reload, shell casing, and bullet-whiz sound generators.
 */
import {
  allocSamples,
  applyEnvelope,
  biquadFilter,
  biquadFilterSweep,
  chirpTone,
  createRng,
  decayEnvelope,
  expoCurve,
  mixAt,
  noiseBuffer,
  noiseBurst,
  partialRing,
  randRange,
  scaleBuffer,
  scrapeNoise,
  sweepTone,
  tanhLimit,
  type Rand,
  type SoundGenerator,
} from './dsp';

const RIFLE_PITCH = [1, 0.955, 1.045, 0.985] as const;
const RIFLE_TONE = [1, 1.12, 0.9, 1.05] as const;

export function genRifleShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = RIFLE_PITCH[variant & 3] ?? 1;
  const tone = RIFLE_TONE[variant & 3] ?? 1;
  const out = allocSamples(sampleRate, 0.32);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.0011, { hpFreq: 2_600 * tone }),
    0,
    2.6,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.02, 0.003, { hpFreq: 1_200, lpFreq: 8e3 }),
    2e-4,
    1.2,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.11, 160 * pitch, 45 * pitch, 0.024, 0.03, 0.003),
    0,
    0.62,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.22, 0.03, {
      hpFreq: 300 * pitch,
      lpFreq: 2_500 * pitch * tone,
      att: 0.0012,
    }),
    0,
    1.5,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.09, 0.016, { bpFreq: 760 * pitch, q: 2.2, att: 0.001 }),
    0,
    0.9,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.16, 0.04, { hpFreq: 4_800 }), 0.001, 0.34, sampleRate);

  const mechOffset = 0.035 + (variant - 1.5) * 0.0015;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [2_150 * pitch, 0.007, 1],
        [3_420 * pitch, 0.006, 0.7],
        [5_230, 0.004, 0.5],
        [880 * pitch, 0.012, 0.5],
      ],
      rand,
    ),
    mechOffset,
    0.26,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.002, { bpFreq: 3_100, q: 1.2 }),
    mechOffset,
    0.3,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [1_780 * pitch, 0.008, 1],
        [2_890 * pitch, 0.006, 0.6],
        [640 * pitch, 0.02, 0.5],
      ],
      rand,
    ),
    mechOffset + 0.027,
    0.17,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.01, 0.002, { bpFreq: 2_400, q: 1.2 }),
    mechOffset + 0.027,
    0.16,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.2,
      [
        [712 * pitch, 0.05, 1],
        [1_466 * pitch, 0.03, 0.4],
      ],
      rand,
    ),
    mechOffset + 0.03,
    0.035,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.46), 1.5);
}

const OUTDOOR_REFLECTIONS_A: ReadonlyArray<readonly [number, number, number]> = [
  [0.066, 0.52, 4_600],
  [0.088, 0.34, 3_600],
  [0.124, 0.3, 2_700],
  [0.169, 0.22, 2e3],
  [0.231, 0.12, 1_400],
];

const OUTDOOR_REFLECTIONS_B: ReadonlyArray<readonly [number, number, number]> = [
  [0.058, 0.5, 4_200],
  [0.097, 0.4, 3_300],
  [0.139, 0.28, 2_500],
  [0.176, 0.2, 1_900],
  [0.262, 0.1, 1_300],
];

export function genRifleTailOut(
  sampleRate: number,
  rand: Rand,
  variant: number,
): [Float32Array, Float32Array] {
  const reflections = variant ? OUTDOOR_REFLECTIONS_B : OUTDOOR_REFLECTIONS_A;
  const renderChannel = (seed: number): Float32Array => {
    const rng = createRng(seed);
    const out = allocSamples(sampleRate, 1.55);
    for (const [time, gain, lpFreq] of reflections) {
      mixAt(
        out,
        noiseBurst(sampleRate, rng, 0.09, 0.016, { hpFreq: 420, lpFreq }),
        time + randRange(rng, -0.004, 0.004),
        gain * randRange(rng, 0.8, 1.1),
        sampleRate,
      );
    }
    const wash = noiseBuffer(sampleRate, 1.5, rng);
    biquadFilterSweep(wash, 'lp', expoCurve(3_400, 380, 0.6), 0.6, sampleRate);
    biquadFilter(wash, 'hp', 130, 0.7, sampleRate);
    mixAt(out, applyEnvelope(wash, sampleRate, decayEnvelope(0.3, 0.05)), 0.03, 0.55, sampleRate);

    const boom = noiseBuffer(sampleRate, 1.2, rng);
    biquadFilter(boom, 'lp', 150, 0.7, sampleRate);
    mixAt(out, applyEnvelope(boom, sampleRate, decayEnvelope(0.26, 0.03)), 0.02, 0.9, sampleRate);
    return out;
  };
  const seed = Math.floor(rand() * 1e9);
  return [renderChannel(seed), renderChannel(seed + 77)];
}

const INDOOR_MODES: ReadonlyArray<readonly [number, number]> = [
  [54, 1],
  [81, 0.8],
  [117, 0.6],
  [163, 0.45],
  [228, 0.3],
];

export function* genRifleTailIn(sampleRate: number, rand: Rand, variant: number): SoundGenerator {
  function* renderChannel(seed: number): Generator<undefined, Float32Array, unknown> {
    const rng = createRng(seed);
    const out = allocSamples(sampleRate, 2.3);
    const wash = noiseBuffer(sampleRate, 2.25, rng);
    biquadFilterSweep(wash, 'lp', expoCurve(2_400, 260, 0.5), 0.7, sampleRate);
    mixAt(out, applyEnvelope(wash, sampleRate, decayEnvelope(0.42, 0.012)), 0.008, 0.6, sampleRate);

    const modeScale = variant ? 1.06 : 1;
    for (const [bandFreq, bandGain] of INDOOR_MODES) {
      const band = noiseBuffer(sampleRate, 2.2, rng);
      biquadFilter(band, 'bp', bandFreq * modeScale, 9, sampleRate);
      mixAt(
        out,
        applyEnvelope(band, sampleRate, decayEnvelope(0.5, 0.02)),
        0.01,
        bandGain * 2.4,
        sampleRate,
      );
      yield;
    }

    const echoSpacing = variant ? 0.051 : 0.044;
    for (let echo = 1; echo < 9; echo += 1) {
      mixAt(
        out,
        noiseBurst(sampleRate, rng, 0.05, 0.009, {
          hpFreq: 500,
          lpFreq: 3_800 / (1 + echo * 0.35),
        }),
        echoSpacing * echo + randRange(rng, -0.003, 0.003),
        0.42 * 0.74 ** echo,
        sampleRate,
      );
    }
    return out;
  }

  const seed = Math.floor(rand() * 1e9);
  return [yield* renderChannel(seed), yield* renderChannel(seed + 131)];
}

export function genRifleDry(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.13);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [2_840, 0.004, 1],
        [4_130, 0.004, 0.7],
        [6_320, 0.003, 0.5],
        [1_210, 0.008, 0.4],
      ],
      rand,
    ),
    0,
    0.7,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.006, 0.0012, { hpFreq: 2e3 }), 0, 0.6, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.08,
      [
        [930, 0.018, 1],
        [1_870, 0.012, 0.5],
      ],
      rand,
    ),
    0.016,
    0.16,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.004, 0.001, { hpFreq: 3e3 }), 0.018, 0.2, sampleRate);
  return out;
}

export function genReloadMagout(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.46);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.03,
      [
        [3_300, 0.004, 1],
        [5_100, 0.003, 0.6],
      ],
      rand,
    ),
    0.004,
    0.45,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.005, 0.001, { hpFreq: 2_500 }),
    0.004,
    0.35,
    sampleRate,
  );
  mixAt(out, scrapeNoise(sampleRate, rand, 0.17, 1_700, 3_400, 190), 0.03, 0.5, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.06, 0.012, { lpFreq: 950 }), 0.2, 0.8, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [415, 0.03, 1],
        [1_140, 0.018, 0.6],
        [2_290, 0.01, 0.4],
        [3_470, 0.006, 0.25],
      ],
      rand,
    ),
    0.2,
    0.42,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.08, 0.02, { bpFreq: 2_600, q: 0.8 }),
    0.215,
    0.14,
    sampleRate,
  );
  return out;
}

export function genReloadMagin(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.5);
  mixAt(out, scrapeNoise(sampleRate, rand, 0.14, 1_250, 2_900, 240), 0, 0.55, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.03,
      [
        [2_600, 0.004, 1],
        [4_300, 0.003, 0.5],
      ],
      rand,
    ),
    0.05,
    0.2,
    sampleRate,
  );
  mixAt(out, chirpTone(sampleRate, 0.07, 190, 88, 0.02, 0.022), 0.15, 0.8, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.05, 0.008, { lpFreq: 1_600 }), 0.15, 0.8, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.1,
      [
        [655, 0.024, 1],
        [1_710, 0.014, 0.6],
        [3_120, 0.008, 0.4],
      ],
      rand,
    ),
    0.15,
    0.4,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.04,
      [
        [3_650, 0.005, 1],
        [5_600, 0.004, 0.6],
        [2_100, 0.007, 0.5],
      ],
      rand,
    ),
    0.187,
    0.42,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.005, 0.001, { hpFreq: 3e3 }), 0.187, 0.36, sampleRate);
  return out;
}

export function genReloadBolt(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.38);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.03,
      [
        [2_900, 0.005, 1],
        [4_600, 0.004, 0.6],
      ],
      rand,
    ),
    0,
    0.3,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.03, 0.01, { bpFreq: 2_200, q: 0.8 }),
    0.004,
    0.25,
    sampleRate,
  );

  const hitOffset = 0.03;
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.02, 0.004, { hpFreq: 1_200 }),
    hitOffset,
    1,
    sampleRate,
  );
  mixAt(out, chirpTone(sampleRate, 0.06, 230, 105, 0.012, 0.018), hitOffset, 0.8, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.15,
      [
        [1_310, 0.03, 1],
        [2_460, 0.024, 0.8],
        [3_920, 0.016, 0.6],
        [5_640, 0.01, 0.45],
        [7_900, 0.006, 0.3],
      ],
      rand,
    ),
    hitOffset,
    0.36,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.3,
      [
        [722, 0.075, 1],
        [1_451, 0.05, 0.35],
      ],
      rand,
    ),
    hitOffset + 0.002,
    0.1,
    sampleRate,
  );
  return tanhLimit(out, 1.3);
}

const SHELL_PITCH = [1, 1.09, 0.93] as const;

export function genShellBounce(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.55);
  const pitch = SHELL_PITCH[variant % 3] ?? 1;
  let time = 0;
  let gain = 1;
  const bounceCount = 2 + (variant !== 1 ? 1 : 0);
  for (let bounce = 0; bounce < bounceCount; bounce += 1) {
    const bouncePitch = pitch * randRange(rand, 0.96, 1.05);
    mixAt(
      out,
      partialRing(
        sampleRate,
        0.22,
        [
          [4_180 * bouncePitch, randRange(rand, 0.03, 0.055), 1],
          [6_830 * bouncePitch, 0.03, 0.7],
          [9_760 * bouncePitch, 0.02, 0.5],
          [11_900 * bouncePitch, 0.012, 0.3],
          [2_470 * bouncePitch, 0.012, 0.3],
        ],
        rand,
      ),
      time,
      gain * 0.5,
      sampleRate,
    );
    mixAt(
      out,
      noiseBurst(sampleRate, rand, 0.004, 8e-4, { hpFreq: 3_500 }),
      time,
      gain * 0.5,
      sampleRate,
    );
    time += randRange(rand, 0.085, 0.15) * (bounce ? 0.75 : 1);
    gain *= randRange(rand, 0.45, 0.62);
  }
  return out;
}

const WHIZ_START = [5_200, 4_300, 6_100] as const;
const WHIZ_END = [1_300, 1e3, 1_700] as const;

export function genWhiz(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.3);
  const noise = noiseBuffer(sampleRate, 0.28, rand);
  const freqStart = WHIZ_START[variant % 3] ?? 5_200;
  const freqEnd = WHIZ_END[variant % 3] ?? 1_300;
  biquadFilterSweep(noise, 'bp', expoCurve(freqStart, freqEnd, 0.8), 3.5, sampleRate);
  for (let i = 0; i < noise.length; i += 1) {
    const t = i / sampleRate;
    const u = (t - 0.05) / (t < 0.05 ? 0.018 : 0.05);
    noise[i] = (noise[i] ?? 0) * Math.exp(-u * u);
  }
  mixAt(out, noise, 0, 1, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.006, 8e-4, { hpFreq: 3e3 }), 0.048, 0.25, sampleRate);
  mixAt(out, sweepTone(sampleRate, 0.2, freqStart * 0.5, freqEnd * 0.6), 0, 0.03, sampleRate);
  return out;
}
