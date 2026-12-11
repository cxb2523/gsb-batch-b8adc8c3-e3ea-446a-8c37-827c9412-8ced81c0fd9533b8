/**
 * Enemy audio (rotors, servos, fire, footsteps, death, alert, telegraph),
 * relay/explosion FX, radio squelch, and UI sound generators.
 */
import {
  allocSamples,
  applyEnvelope,
  biquadFilter,
  biquadFilterSweep,
  chirpTone,
  decayEnvelope,
  expoCurve,
  grainCloud,
  mixAt,
  noiseBuffer,
  noiseBurst,
  partialRing,
  processNoiseTail,
  randRange,
  roundTo,
  scaleBuffer,
  sweepTone,
  tanhLimit,
  TAU,
  type Rand,
  type SoundGenerator,
} from './dsp';

const SPOTTER_ROTORS: ReadonlyArray<readonly [number, number]> = [
  [184, 2.5],
  [207.5, 3.5],
  [233, 2],
  [258.5, 4.5],
];

export function* genSpotterRotor(sampleRate: number, rand: Rand): SoundGenerator {
  const len = sampleRate * 2;
  const out = new Float32Array(len);
  for (const [rotorFreq, rotorLfoRate] of SPOTTER_ROTORS) {
    const freq = roundTo(rotorFreq, 2);
    const lfoRate = roundTo(rotorLfoRate, 2);
    const phase = rand() * TAU;
    const lfoPhase = rand() * TAU;
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      const theta = TAU * freq * t + phase;
      out[i] =
        (out[i] ?? 0) +
        (Math.sin(theta) +
          0.5 * Math.sin(2 * theta + 1) +
          0.3 * Math.sin(3 * theta + 2) +
          0.16 * Math.sin(4 * theta) +
          0.08 * Math.sin(6 * theta)) *
          (0.72 + 0.28 * Math.sin(TAU * lfoRate * t + lfoPhase)) *
          0.25;
    }
    yield;
  }
  const hiss = processNoiseTail(
    sampleRate,
    2,
    rand,
    (buf) => {
      biquadFilter(buf, 'hp', 1_100, 0.7, sampleRate);
      biquadFilter(buf, 'lp', 5_200, 0.7, sampleRate);
    },
    0.25,
  );
  const chopRate = roundTo(46, 2);
  for (let i = 0; i < len; i += 1) {
    out[i] =
      (out[i] ?? 0) +
      (hiss[i] ?? 0) * (0.55 + 0.45 * Math.sin((TAU * chopRate * i) / sampleRate)) * 0.5;
  }
  return out;
}

export function genLurcherServo(sampleRate: number, rand: Rand): Float32Array {
  const len = sampleRate * 2;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const vibrato = 1.1 * Math.sin(TAU * 0.5 * t) + 0.5 * Math.sin(TAU * 1.5 * t + 1);
    const theta = TAU * 310 * t + vibrato;
    const amp = 0.7 + 0.3 * Math.sin(TAU * 1.5 * t);
    let sample =
      (Math.sin(theta) + 0.45 * Math.sin(2 * theta + vibrato) + 0.2 * Math.sin(4 * theta + 0.5)) *
      0.3 *
      amp;
    const gearTheta = TAU * 62 * t;
    sample +=
      (Math.sin(gearTheta) +
        0.5 * Math.sin(2 * gearTheta) +
        0.33 * Math.sin(3 * gearTheta) +
        0.2 * Math.sin(5 * gearTheta)) *
      0.28;
    out[i] = sample;
  }
  const hiss = processNoiseTail(
    sampleRate,
    2,
    rand,
    (buf) => {
      biquadFilter(buf, 'hp', 2_800, 0.7, sampleRate);
      biquadFilter(buf, 'lp', 7e3, 0.7, sampleRate);
    },
    0.25,
  );
  for (let i = 0; i < len; i += 1) {
    out[i] =
      (out[i] ?? 0) +
      (hiss[i] ?? 0) * 0.12 * (0.6 + 0.4 * Math.sin((TAU * 1.5 * i) / sampleRate + 2));
  }
  return out;
}

export function genRelayHum(sampleRate: number, rand: Rand): Float32Array {
  const len = sampleRate * 2;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const theta = TAU * 50 * t;
    out[i] =
      (Math.sin(theta) * 0.5 +
        Math.sin(2 * theta + 0.4) +
        0.5 * Math.sin(3 * theta + 1) +
        0.3 * Math.sin(4 * theta) +
        0.22 * Math.sin(6 * theta + 2) +
        0.12 * Math.sin(10 * theta)) *
        0.3 *
        (0.9 + 0.1 * Math.sin(TAU * 0.5 * t)) +
      Math.sin(TAU * 4_100 * t) * 0.012 * (0.6 + 0.4 * Math.sin(TAU * 1 * t)) +
      Math.sin(TAU * 1_250 * t + 0.6 * Math.sin(TAU * 2 * t)) * 0.02;
  }
  const buzz = processNoiseTail(
    sampleRate,
    2,
    rand,
    (buf) => {
      biquadFilter(buf, 'bp', 2_100, 1.2, sampleRate);
    },
    0.25,
  );
  for (let i = 0; i < len; i += 1) {
    out[i] =
      (out[i] ?? 0) +
      (buzz[i] ?? 0) * 0.16 * (0.5 + 0.5 * Math.sin((TAU * 100 * i) / sampleRate)) ** 3;
  }
  return out;
}

export function genSpotterFire(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.3);
  const pitch = variant ? 1.07 : 1;
  let phase = 0;

  mixAt(out, noiseBurst(sampleRate, rand, 0.008, 0.0012, { hpFreq: 3_200 }), 0, 1.1, sampleRate);
  const zap = allocSamples(sampleRate, 0.12);
  for (let i = 0; i < zap.length; i += 1) {
    const t = i / sampleRate;
    const freq = (380 + 620 * Math.exp(-t / 0.018)) * pitch;
    phase += freq / sampleRate;
    const saw = 2 * (phase - Math.floor(phase)) - 1;
    zap[i] = (saw + 0.5 * Math.sign(Math.sin(TAU * phase * 2.02))) * Math.exp(-t / 0.024);
  }
  biquadFilter(zap, 'bp', 1_500 * pitch, 0.9, sampleRate);
  mixAt(out, zap, 0, 1.5, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.08, 0.014, { bpFreq: 2_400 * pitch, q: 1.4 }),
    0,
    0.7,
    sampleRate,
  );
  mixAt(out, chirpTone(sampleRate, 0.05, 240, 120, 0.012, 0.014), 0, 0.5, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [3_400 * pitch, 0.006, 1],
        [5_200, 0.005, 0.6],
        [1_900, 0.008, 0.5],
      ],
      rand,
    ),
    0.021,
    0.2,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.15, 0.04, { hpFreq: 6e3 }), 0.002, 0.1, sampleRate);
  return tanhLimit(scaleBuffer(out, 0.6), 1.6);
}

export function genLurcherFire(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.48);
  const pitch = variant ? 0.94 : 1;
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.002, { hpFreq: 1_500, lpFreq: 6e3 }),
    0,
    0.7,
    sampleRate,
  );
  mixAt(out, chirpTone(sampleRate, 0.3, 112 * pitch, 37 * pitch, 0.035, 0.07), 0, 1.4, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.3, 0.045, { hpFreq: 90, lpFreq: 900 * pitch }),
    0,
    1.2,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.12, 0.024, { bpFreq: 420 * pitch, q: 1.6 }),
    0,
    1.2,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [310 * pitch, 0.03, 1],
        [642 * pitch, 0.022, 0.7],
        [985 * pitch, 0.016, 0.5],
        [2_200, 0.006, 0.3],
      ],
      rand,
    ),
    0.055,
    0.3,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.02, 0.004, { bpFreq: 1_800, q: 1 }),
    0.055,
    0.25,
    sampleRate,
  );
  return tanhLimit(scaleBuffer(out, 0.42), 1.8);
}

const LURCHER_STEP_PITCH = [1, 1.07, 0.93] as const;

export function genLurcherStep(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.42);
  const pitch = LURCHER_STEP_PITCH[variant % 3] ?? 1;
  mixAt(out, sweepTone(sampleRate, 0.035, 920 * pitch, 610 * pitch), 0, 0.06, sampleRate);
  const thudOffset = 0.03;
  mixAt(
    out,
    chirpTone(sampleRate, 0.2, 84 * pitch, 41, 0.03, 0.05, 0.002),
    thudOffset,
    1.1,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.12, 0.03, { lpFreq: 360 }),
    thudOffset,
    1.1,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.03, 0.006, { lpFreq: 2_600, hpFreq: 500 }),
    thudOffset,
    0.4,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [522 * pitch, 0.026, 1],
        [1_133 * pitch, 0.02, 0.7],
        [1_871 * pitch, 0.014, 0.5],
        [3_040 * pitch, 0.008, 0.3],
      ],
      rand,
    ),
    thudOffset,
    0.2,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.14, 0.04, { hpFreq: 3e3, att: 0.006 }),
    thudOffset + 0.01,
    0.06,
    sampleRate,
  );
  return tanhLimit(out, 1.5);
}

const SPOTTER_DIE_FREQS = [184, 207, 233, 258] as const;

export function genSpotterDie(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 1.5);
  const phases = [0, 0, 0, 0];
  mixAt(out, noiseBurst(sampleRate, rand, 0.02, 0.004, { hpFreq: 2_500 }), 0, 0.9, sampleRate);

  const spinLen = Math.round(1.1 * sampleRate);
  for (let i = 0; i < spinLen; i += 1) {
    const t = i / sampleRate;
    const pitchScale = 0.16 ** t * (1 + 0.06 * Math.sin(TAU * (9 - 5 * t) * t));
    let sum = 0;
    for (let k = 0; k < 4; k += 1) {
      const nextPhase =
        (phases[k] ?? 0) + (TAU * (SPOTTER_DIE_FREQS[k] ?? 184) * pitchScale) / sampleRate;
      phases[k] = nextPhase;
      sum += Math.sin(nextPhase) + 0.5 * Math.sin(2 * nextPhase) + 0.3 * Math.sin(3 * nextPhase);
    }
    const stutter = 0.6 + 0.4 * Math.sign(Math.sin(TAU * (26 - 16 * t) * t));
    out[i] = (out[i] ?? 0) + sum * 0.16 * stutter * Math.exp(-t / 0.55) * (1 - Math.exp(-t / 0.01));
  }

  const noise = noiseBuffer(sampleRate, 1, rand);
  biquadFilterSweep(noise, 'bp', expoCurve(3_200, 500), 1, sampleRate);
  mixAt(out, applyEnvelope(noise, sampleRate, decayEnvelope(0.35, 0.01)), 0, 0.3, sampleRate);

  const crashTime = 0.72;
  mixAt(out, noiseBurst(sampleRate, rand, 0.2, 0.035, { lpFreq: 3e3 }), crashTime, 1, sampleRate);
  mixAt(out, chirpTone(sampleRate, 0.12, 130, 55, 0.02, 0.035), crashTime, 0.8, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.4,
      [
        [705, 0.07, 1],
        [1_490, 0.05, 0.7],
        [2_610, 0.035, 0.5],
        [4_020, 0.02, 0.3],
      ],
      rand,
    ),
    crashTime,
    0.28,
    sampleRate,
  );
  mixAt(
    out,
    grainCloud(sampleRate, rand, 0.7, 26, {
      from: 0.02,
      fall: 1.7,
      hpFreq: 1_500,
      ampFall: 0.2,
      maxLen: 0.008,
    }),
    crashTime,
    0.5,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.2,
      [
        [1_900, 0.03, 1],
        [3_350, 0.02, 0.6],
      ],
      rand,
    ),
    crashTime + 0.19,
    0.14,
    sampleRate,
  );
  return tanhLimit(out, 1.4);
}

const LURCHER_DIE_HITS: ReadonlyArray<readonly [number, number, number]> = [
  [0.62, 1, 1],
  [0.84, 0.75, 1.22],
  [0.98, 0.5, 0.86],
  [1.17, 0.42, 1.4],
  [1.33, 0.22, 1.1],
];

export function genLurcherDie(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 1.9);
  let sawPhase = 0;
  let sinePhase = 0;
  const groan = allocSamples(sampleRate, 1.3);
  for (let i = 0; i < groan.length; i += 1) {
    const t = i / sampleRate;
    const freq = 30 + 112 * (1 - t / 1.3) ** 1.6;
    sawPhase += freq / sampleRate;
    sinePhase += (180 + 1_050 * Math.exp(-t / 0.3)) / sampleRate;
    groan[i] =
      (2 * (sawPhase - Math.floor(sawPhase)) - 1) *
        (1 - Math.exp(-t / 0.02)) *
        (1 - t / 1.3) ** 0.7 +
      Math.sin(TAU * sinePhase) * 0.25 * Math.exp(-t / 0.4);
  }
  biquadFilterSweep(groan, 'lp', expoCurve(1_100, 160), 2.5, sampleRate);
  mixAt(out, groan, 0, 0.55, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.03, 0.006, { hpFreq: 2e3 }), 0, 0.5, sampleRate);

  for (const [hitTime, hitGain, pitchScale] of LURCHER_DIE_HITS) {
    mixAt(
      out,
      chirpTone(sampleRate, 0.1, 105 * pitchScale, 48, 0.02, 0.035),
      hitTime,
      hitGain * 0.9,
      sampleRate,
    );
    mixAt(
      out,
      noiseBurst(sampleRate, rand, 0.08, 0.016, { lpFreq: 2_400 }),
      hitTime,
      hitGain * 0.8,
      sampleRate,
    );
    mixAt(
      out,
      partialRing(
        sampleRate,
        0.3,
        [
          [388 * pitchScale, 0.07, 1],
          [861 * pitchScale, 0.05, 0.7],
          [1_540 * pitchScale, 0.035, 0.5],
          [2_750 * pitchScale, 0.02, 0.35],
        ],
        rand,
      ),
      hitTime,
      hitGain * 0.3,
      sampleRate,
    );
  }

  mixAt(
    out,
    grainCloud(sampleRate, rand, 1, 22, {
      from: 0,
      fall: 1.2,
      hpFreq: 1_800,
      ampFall: 0.4,
      maxLen: 0.007,
    }),
    0.62,
    0.3,
    sampleRate,
  );
  return tanhLimit(scaleBuffer(out, 0.55), 1.5);
}

export function genAlert(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.52);
  const baseFreq = variant ? 622 : 1_320;
  const secondFreq = baseFreq * Math.SQRT2;
  let phase = 0;

  const addBeep = (start: number, dur: number, freq: number, bend: number): void => {
    const len = Math.round(dur * sampleRate);
    const offset = Math.round(start * sampleRate);
    for (let i = 0; i < len; i += 1) {
      const frac = i / len;
      const t = i / sampleRate;
      phase += (TAU * freq * (1 + bend * frac)) / sampleRate;
      const osc = Math.sin(phase + 1.6 * Math.sin(phase * 0.25) + 0.4 * Math.sin(TAU * 71 * t));
      out[offset + i] =
        (out[offset + i] ?? 0) +
        Math.tanh(osc * 2.2) *
          Math.min(1, i / (0.004 * sampleRate), (len - i) / (0.012 * sampleRate));
    }
  };

  addBeep(0, 0.09, baseFreq, 0);
  addBeep(0.12, 0.17, secondFreq, -0.05);
  if (variant) addBeep(0.3, 0.2, baseFreq * 0.5, 0.5);

  biquadFilter(out, 'bp', variant ? 1_100 : 2_100, 0.6, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.4, 0.2, { hpFreq: 4e3, att: 0.02 }),
    0,
    0.03,
    sampleRate,
  );
  return out;
}

export function genTelegraph(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 0.6);
  const len = out.length;
  const rampEnd = 0.55;
  let phaseA = 0;
  let phaseB = 0;

  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const ramp = Math.min(1, t / rampEnd);
    const env = ramp ** 1.4 * (t < rampEnd ? 1 : Math.exp(-(t - rampEnd) / 0.008));
    if (variant) {
      phaseA += (170 + 380 * ramp * ramp) / sampleRate;
      phaseB += (680 + 900 * ramp) / sampleRate;
      const saw = 2 * (phaseA - Math.floor(phaseA)) - 1;
      out[i] = (saw * (0.7 + 0.3 * Math.sin(TAU * 38 * t)) + 0.35 * Math.sin(TAU * phaseB)) * env;
    } else {
      phaseA += (620 + 1_900 * ramp * ramp * ramp) / sampleRate;
      phaseB += ((1_240 + 3_800 * ramp * ramp * ramp) * 1.003) / sampleRate;
      out[i] =
        (Math.sin(TAU * phaseA) +
          0.4 * Math.sin(TAU * phaseB) +
          0.25 * Math.sign(Math.sin(TAU * phaseA * 0.5))) *
        env *
        (0.8 + 0.2 * Math.sin(TAU * (20 + 60 * ramp) * t));
    }
  }

  biquadFilter(out, 'lp', variant ? 2_600 : 7e3, 0.7, sampleRate);
  biquadFilter(out, 'hp', variant ? 120 : 400, 0.7, sampleRate);

  const tickCount = variant ? 7 : 5;
  const tickF1 = variant ? 1_500 : 3_800;
  const tickF2 = variant ? 2_600 : 6_100;
  for (let k = 0; k < tickCount; k += 1) {
    const tickTime = rampEnd * Math.sqrt(k / tickCount);
    mixAt(
      out,
      partialRing(
        sampleRate,
        0.03,
        [
          [tickF1, 0.004, 1],
          [tickF2, 0.003, 0.6],
        ],
        rand,
      ),
      tickTime,
      0.12 + (0.2 * k) / tickCount,
      sampleRate,
    );
  }
  return out;
}

export function genExplosion(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 3);
  const pitch = variant ? 0.9 : 1;

  mixAt(out, noiseBurst(sampleRate, rand, 0.03, 0.006, { hpFreq: 1_500 }), 0, 1.8, sampleRate);
  mixAt(out, chirpTone(sampleRate, 1.6, 96 * pitch, 27, 0.16, 0.36, 0.001), 0, 0.85, sampleRate);

  const blast = noiseBuffer(sampleRate, 1.6, rand);
  biquadFilterSweep(blast, 'lp', expoCurve(2_800, 260, 0.5), 0.7, sampleRate);
  mixAt(out, applyEnvelope(blast, sampleRate, decayEnvelope(0.26, 0.002)), 0, 3.2, sampleRate);

  const rumble = noiseBuffer(sampleRate, 2.6, rand);
  biquadFilter(rumble, 'lp', 120, 0.7, sampleRate);
  mixAt(out, applyEnvelope(rumble, sampleRate, decayEnvelope(0.7, 0.03)), 0, 2.2, sampleRate);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.5, 0.09, { bpFreq: 520 * pitch, q: 1.2 }),
    0,
    1.3,
    sampleRate,
  );
  mixAt(
    out,
    grainCloud(sampleRate, rand, 2.5, 120, {
      from: 0.25,
      fall: 1.5,
      hpFreq: 1_500,
      lpFreq: 9e3,
      ampFall: 0.8,
      maxLen: 0.01,
    }),
    0,
    0.5,
    sampleRate,
  );
  for (let i = 0; i < 7; i += 1) {
    const freq = randRange(rand, 900, 3_600);
    mixAt(
      out,
      partialRing(
        sampleRate,
        0.2,
        [
          [freq, randRange(rand, 0.02, 0.06), 1],
          [freq * 1.61, 0.02, 0.5],
        ],
        rand,
      ),
      randRange(rand, 0.4, 1.9),
      randRange(rand, 0.03, 0.09),
      sampleRate,
    );
  }
  return tanhLimit(scaleBuffer(out, 0.36), 1.7);
}

export function genRelayCut(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 1.7);
  mixAt(out, noiseBurst(sampleRate, rand, 0.01, 0.002, { hpFreq: 2_500 }), 0, 1, sampleRate);

  const crackle = noiseBuffer(sampleRate, 0.5, rand);
  biquadFilter(crackle, 'bp', 3e3, 0.8, sampleRate);
  let gate = 1;
  for (let i = 0; i < crackle.length; i += 1) {
    const t = i / sampleRate;
    if (i % 220 === 0) {
      gate = rand() < 0.55 + 0.4 * (1 - t / 0.5) ? 1 : 0;
    }
    const humPulse = Math.sin(TAU * 100 * t);
    crackle[i] =
      ((crackle[i] ?? 0) * (humPulse > -0.2 ? 1 : 0.15) +
        0.35 * Math.sign(humPulse) * (rand() - 0.3)) *
      gate *
      Math.exp(-t / 0.3);
  }
  mixAt(out, crackle, 0.005, 0.8, sampleRate);

  const spindown = allocSamples(sampleRate, 1.25);
  let humPhase = 0;
  let whinePhase = 0;
  for (let i = 0; i < spindown.length; i += 1) {
    const t = i / sampleRate;
    const pitchScale = 0.22 ** (t / 1.2);
    humPhase += (TAU * 100 * pitchScale) / sampleRate;
    whinePhase += (TAU * (150 + 1_900 * (1 - t / 1.25) ** 2.2)) / sampleRate;
    spindown[i] =
      ((Math.sin(humPhase) +
        0.6 * Math.sin(2 * humPhase) +
        0.4 * Math.sin(3 * humPhase) +
        0.25 * Math.sin(5 * humPhase)) *
        0.5 +
        Math.sin(whinePhase) * 0.22) *
      (1 - t / 1.25) ** 1.2 *
      (1 - Math.exp(-t / 0.03));
  }
  mixAt(out, spindown, 0.4, 0.8, sampleRate);
  mixAt(out, chirpTone(sampleRate, 0.12, 140, 60, 0.03, 0.04), 0.4, 0.5, sampleRate);
  return tanhLimit(out, 1.3);
}

export function genRadioSquelch(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.16);
  mixAt(out, noiseBurst(sampleRate, rand, 0.13, 0.002, { hpFreq: 1_200 }), 0, 0.55, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.03,
      [
        [2_400, 0.004, 1],
        [1_150, 0.006, 0.6],
      ],
      rand,
    ),
    0,
    0.8,
    sampleRate,
  );
  return out;
}

export function genUiClick(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.09);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.08,
      [
        [1_820, 0.009, 1],
        [2_730, 0.007, 0.6],
        [640, 0.012, 0.5],
      ],
      rand,
    ),
    0,
    1,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.004, 0.001, { hpFreq: 2_500 }), 0, 0.5, sampleRate);
  return out;
}

export function genUiHover(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 0.06);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [3_200, 0.008, 1],
        [4_800, 0.005, 0.3],
      ],
      rand,
    ),
    0,
    1,
    sampleRate,
  );
  return out;
}
