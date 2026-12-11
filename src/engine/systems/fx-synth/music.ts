/**
 * Cordon's score: adaptive music stems and stingers, all synthesized offline.
 *
 * Identity (chosen to share nothing with the game this one grew out of — no D minor, no 4/4 loop, no brass or saw
 * pads, no bell call-and-answer):
 * - C♯ Phrygian, 84 BPM in 7/8 grouped 2+2+3 (an uneven, "limping" pulse for a quarantined harbour);
 * - progression built on the Phrygian ♭II: C♯5 · Dmaj7 · Bm(add9) · A/C♯, two bars each;
 * - instruments: a radio-static bed with a sub drone, a metallic FM pulse, struck-steel percussion, a bowed
 *   cello-like voice, and a "signal" motif played as radio pings (E–D–E–C♯: the mode's ♭2 sinking home).
 *
 * Stems share one loop grid (MUSIC_CONFIG); audio.ts starts them together and changes their mix only on bar lines.
 */
import {
  allocSamples,
  biquadFilter,
  biquadFilterSweep,
  chirpTone,
  createRng,
  midiToFreq,
  mixAt,
  mixCircular,
  noiseBuffer,
  noiseBurst,
  partialRing,
  tanhLimit,
  TAU,
  type Rand,
  type SoundGenerator,
} from './dsp';

const BPM = 84;
const EIGHTH = 60 / BPM / 2;
/** 7/8: seven eighths per bar, grouped 2+2+3. */
const BAR = EIGHTH * 7;
const LOOP_BARS = 8;
/** Eighth positions that start a group (accents) within a 7/8 bar. */
const GROUP_STARTS = [0, 2, 4] as const;

export const MUSIC_CONFIG = {
  bpm: BPM,
  eighth: EIGHTH,
  bar: BAR,
  beatsPerBar: 7,
  loopBars: LOOP_BARS,
  sampleRate: 32e3,
} as const;

/** One chord per two bars: root (MIDI) and chord tones as semitones above it. */
interface Chord {
  root: number;
  tones: readonly number[];
}
/** C♯5 (open, with the ♭2 rub) · Dmaj7 (♭II) · Bm(add9) · A/C♯ — tonic pedal returns under the last. */
const CHORDS: readonly Chord[] = [
  { root: 37, tones: [0, 7, 12, 13, 19] },
  { root: 38, tones: [0, 4, 7, 11, 16] },
  { root: 35, tones: [0, 3, 7, 14, 15] },
  { root: 37, tones: [-4, 0, 3, 8, 12] },
];

/**
 * Signal motif (MIDI, eighth offset within the 8-bar loop): call E–D–E–C♯ (the mode's ♭2, D, sinking to the tonic),
 * answered by A–G♯–A–E four bars later.
 */
export const SIGNAL_MOTIF: readonly (readonly [number, number])[] = [
  [64, 0],
  [62, 2],
  [64, 4],
  [61, 7],
  [57, 28],
  [56, 30],
  [57, 32],
  [52, 35],
];

const loopLen = (sampleRate: number, bars = LOOP_BARS): number =>
  Math.round(BAR * bars * sampleRate);
const chordAt = (bar: number): Chord => CHORDS[Math.floor(bar / 2) % CHORDS.length]!;

// ---- Voices --------------------------------------------------------------------------------------------------------

/** Two-operator FM pluck: inharmonic ratio for a struck-metal "ting" with a soft body. */
function fmPluck(sampleRate: number, freq: number, dur: number, bright: number): Float32Array {
  const out = allocSamples(sampleRate, dur);
  const ratio = 3.5;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    const index = bright * 3.2 * Math.exp(-t / 0.05);
    const mod = Math.sin(TAU * freq * ratio * t) * index;
    out[i] = Math.sin(TAU * freq * t + mod) * Math.exp(-t / 0.22) * (1 - Math.exp(-t / 0.002));
  }
  return out;
}

/**
 * Bowed string: additive harmonics falling off like a sawtooth but filtered by a body resonance, slow bow attack,
 * delayed vibrato and a breath of bow noise. Gives a cello / viola line without any sampled material.
 */
function bowed(
  sampleRate: number,
  freq: number,
  dur: number,
  rand: Rand,
  attack = 0.35,
): Float32Array {
  const out = allocSamples(sampleRate, dur);
  const harmonics = 14;
  const amps: number[] = [];
  for (let h = 1; h <= harmonics; h += 1) {
    // Body formants near 300 Hz and 2.2 kHz
    const f = freq * h;
    const body =
      0.5 + Math.exp(-(((f - 300) / 220) ** 2)) + 0.6 * Math.exp(-(((f - 2200) / 700) ** 2));
    amps.push((body / h) * (f < sampleRate * 0.45 ? 1 : 0));
  }
  const release = Math.min(0.6, dur * 0.3);
  // One sin/cos per sample for the fundamental; harmonic h is z^h by complex multiplication (cheap at boot)
  let phase = rand() * TAU;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    const vib = 1 + 0.0045 * Math.sin(TAU * 5.1 * t) * Math.min(1, Math.max(0, (t - 0.4) / 0.6));
    const env = Math.min(1, t / attack) * Math.min(1, (dur - t) / release);
    phase += (TAU * freq * vib) / sampleRate;
    const c = Math.cos(phase);
    const sn = Math.sin(phase);
    let zr = c;
    let zi = sn;
    let s = 0;
    for (let h = 0; h < harmonics; h += 1) {
      s += zi * amps[h]!;
      const nr = zr * c - zi * sn;
      zi = zr * sn + zi * c;
      zr = nr;
    }
    out[i] = s * env * 0.32;
  }
  const bow = noiseBuffer(sampleRate, dur, rand);
  biquadFilter(bow, 'bp', Math.min(4000, freq * 6), 0.9, sampleRate);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    out[i] = out[i]! + bow[i]! * 0.025 * Math.min(1, t / attack) * Math.min(1, (dur - t) / release);
  }
  return out;
}

/** Struck steel (container wall / rail): a few inharmonic modes plus a short noise smack. */
function steelHit(sampleRate: number, rand: Rand, low: number, decay: number): Float32Array {
  const ring = partialRing(
    sampleRate,
    decay * 3,
    [
      [low, decay, 1],
      [low * 1.59, decay * 0.7, 0.6],
      [low * 2.35, decay * 0.5, 0.45],
      [low * 3.62, decay * 0.3, 0.25],
    ],
    rand,
  );
  const smack = noiseBurst(sampleRate, rand, 0.12, 0.02, { bpFreq: low * 6, q: 0.7 });
  mixAt(ring, smack, 0, 0.6, sampleRate);
  return ring;
}

/** Radio ping: a sine with a quick upward FM chirp and a short static tick on its front edge. */
function ping(sampleRate: number, rand: Rand, freq: number): Float32Array {
  const out = chirpTone(sampleRate, 1.6, freq * 1.06, freq, 0.012, 0.42, 0.003);
  const tick = noiseBurst(sampleRate, rand, 0.03, 0.006, { hpFreq: 2500 });
  mixAt(out, tick, 0, 0.18, sampleRate);
  return out;
}

// ---- Stems (8 bars, 20 s; percussion 4 bars) -----------------------------------------------------------------------

/** Static bed: band-passed radio noise sweeping slowly plus a sub drone on each chord root (stereo). */
export function* genMusicBed(sampleRate: number, rand: Rand): SoundGenerator {
  const len = loopLen(sampleRate);
  function* channel(rng: Rand): Generator<undefined, Float32Array, unknown> {
    const out = new Float32Array(len);
    const loopSec = len / sampleRate;
    const hiss = noiseBuffer(sampleRate, loopSec, rng);
    // Phase drawn once per channel: the sweep callback runs every 32 samples and must stay smooth
    const ph = rng() * 2;
    biquadFilterSweep(
      hiss,
      'bp',
      (frac) => 900 + 650 * Math.sin(TAU * frac * 3 + ph) + 300 * Math.sin(TAU * frac * 7),
      2.4,
      sampleRate,
    );
    yield;
    for (let i = 0; i < len; i += 1) {
      const frac = i / len;
      // Breathing static: 3 and 7 swells per loop (off the bar grid, but seamless at the loop point)
      hiss[i] =
        hiss[i]! * (0.35 + 0.25 * Math.sin(TAU * frac * 3) + 0.15 * Math.sin(TAU * frac * 7 + 1));
    }
    mixCircular(out, hiss, 0, 0.22, sampleRate);
    yield;
    for (let bar = 0; bar < LOOP_BARS; bar += 2) {
      const chord = chordAt(bar);
      const f = midiToFreq(chord.root - 12);
      const drone = allocSamples(sampleRate, BAR * 2 + 0.8);
      for (let i = 0; i < drone.length; i += 1) {
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.6) * Math.min(1, (drone.length / sampleRate - t) / 0.8);
        drone[i] = (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t + 0.5)) * env;
      }
      mixCircular(out, drone, bar * BAR - 0.4, 0.34, sampleRate);
      yield;
    }
    // A thin "wire" tone high above: G♯5 detuned against itself, the cordon's hum; whole cycles per loop (no seam)
    const wire = allocSamples(sampleRate, loopSec);
    const fw = Math.round(midiToFreq(80) * loopSec) / loopSec;
    const fw2 = Math.round(midiToFreq(80) * 1.004 * loopSec) / loopSec;
    for (let i = 0; i < wire.length; i += 1) {
      const t = i / sampleRate;
      wire[i] =
        (Math.sin(TAU * fw * t) + Math.sin(TAU * fw2 * t)) *
        (0.5 + 0.5 * Math.sin((TAU * 2 * i) / wire.length));
      if ((i & 0xffff) === 0xffff) yield;
    }
    mixCircular(out, wire, 0, 0.025, sampleRate);
    return out;
  }
  return [
    yield* channel(createRng(Math.floor(rand() * 1e9))),
    yield* channel(createRng(Math.floor(rand() * 1e9))),
  ];
}

/** Pulse: FM plucks on every eighth, accented 2+2+3, walking chord tones; a sub thud on each group start. */
export function* genMusicPulse(sampleRate: number): SoundGenerator {
  const out = new Float32Array(loopLen(sampleRate));
  const pattern = [0, 2, 1, 3, 0, 4, 2] as const;
  for (let bar = 0; bar < LOOP_BARS; bar += 1) {
    const chord = chordAt(bar);
    for (let step = 0; step < 7; step += 1) {
      const accent = (GROUP_STARTS as readonly number[]).includes(step) ? 1 : 0.5;
      const tone = chord.tones[pattern[step]!]! + 12;
      const t = (bar * 7 + step) * EIGHTH;
      mixCircular(
        out,
        fmPluck(sampleRate, midiToFreq(chord.root + tone), 0.9, accent),
        t,
        0.32 * accent,
        sampleRate,
      );
      if (accent === 1) {
        mixCircular(out, chirpTone(sampleRate, 0.4, 90, 45, 0.04, 0.12), t, 0.4, sampleRate);
      }
    }
    yield;
  }
  return tanhLimit(out, 1.2);
}

/** Percussion (4 bars): struck steel on the group starts, a clank on the 7th eighth, ticks on every eighth. */
export function* genMusicPerc(sampleRate: number, rand: Rand): SoundGenerator {
  const out = new Float32Array(loopLen(sampleRate, 4));
  for (let bar = 0; bar < 4; bar += 1) {
    const t0 = bar * BAR;
    mixCircular(out, steelHit(sampleRate, rand, 62, 0.35), t0, 1, sampleRate);
    mixCircular(out, steelHit(sampleRate, rand, 88, 0.22), t0 + 2 * EIGHTH, 0.55, sampleRate);
    mixCircular(out, steelHit(sampleRate, rand, 74, 0.28), t0 + 4 * EIGHTH, 0.75, sampleRate);
    mixCircular(
      out,
      noiseBurst(sampleRate, rand, 0.1, 0.025, { bpFreq: 2300, q: 3 }),
      t0 + 6 * EIGHTH,
      0.4,
      sampleRate,
    );
    for (let step = 0; step < 14; step += 1) {
      const onGroup = step % 2 === 0 && (GROUP_STARTS as readonly number[]).includes(step / 2);
      mixCircular(
        out,
        noiseBurst(sampleRate, rand, 0.05, 0.006, { hpFreq: 5500 }),
        t0 + step * EIGHTH * 0.5,
        onGroup ? 0.22 : step % 2 ? 0.07 : 0.13,
        sampleRate,
      );
    }
    // Bar 4: a falling steel fill into the loop point
    if (bar === 3) {
      for (let k = 0; k < 3; k += 1) {
        mixCircular(
          out,
          steelHit(sampleRate, rand, 120 - k * 18, 0.18),
          t0 + (4.5 + k * 0.75) * EIGHTH,
          0.5,
          sampleRate,
        );
      }
    }
    yield;
  }
  return tanhLimit(out, 1.3);
}

/** Cello: long bowed chord tones (root + upper line), swelling across each two-bar chord. */
export function* genMusicCello(sampleRate: number, rand: Rand): SoundGenerator {
  const out = new Float32Array(loopLen(sampleRate));
  for (let bar = 0; bar < LOOP_BARS; bar += 2) {
    const chord = chordAt(bar);
    const t = bar * BAR;
    mixCircular(
      out,
      bowed(sampleRate, midiToFreq(chord.root), BAR * 2 + 0.3, rand, 0.5),
      t,
      0.5,
      sampleRate,
    );
    yield;
    // Upper line moves inside the chord (on the first chord it is the ♭2, D, rubbing against the C♯ root)
    const upper = chord.tones[3]! + 12;
    mixCircular(
      out,
      bowed(sampleRate, midiToFreq(chord.root + upper), BAR * 1.2, rand, 0.4),
      t + BAR * 0.15,
      0.32,
      sampleRate,
    );
    mixCircular(
      out,
      bowed(sampleRate, midiToFreq(chord.root + chord.tones[2]! + 12), BAR * 0.9, rand, 0.3),
      t + BAR * 1.15,
      0.28,
      sampleRate,
    );
    yield;
  }
  return out;
}

/** Signal: the motif as radio pings with a dotted-eighth echo. */
export function* genMusicSignal(sampleRate: number, rand: Rand): SoundGenerator {
  const out = new Float32Array(loopLen(sampleRate));
  for (const [note, eighth] of SIGNAL_MOTIF) {
    const tone = ping(sampleRate, rand, midiToFreq(note));
    const t = eighth * EIGHTH;
    mixCircular(out, tone, t, 0.45, sampleRate);
    mixCircular(out, tone, t + EIGHTH * 1.5, 0.16, sampleRate);
    mixCircular(out, tone, t + EIGHTH * 3, 0.06, sampleRate);
    yield;
  }
  return out;
}

// ---- Stingers ------------------------------------------------------------------------------------------------------

/** Objective: a rising C♯ Phrygian figure ending on the ♭2 (D), left unresolved — the job is not done. */
export function* genObjective(sampleRate: number, rand: Rand): SoundGenerator {
  const out = allocSamples(sampleRate, 2.8);
  const notes = [61, 64, 68, 74] as const;
  notes.forEach((note, i) => {
    mixAt(
      out,
      ping(sampleRate, rand, midiToFreq(note)),
      i * EIGHTH * 0.5,
      0.42 + i * 0.06,
      sampleRate,
    );
  });
  mixAt(out, steelHit(sampleRate, rand, 62, 0.4), 0, 0.6, sampleRate);
  yield;
  mixAt(out, bowed(sampleRate, midiToFreq(49), 2.2, rand, 0.25), 0.1, 0.35, sampleRate);
  return out;
}

/** All objectives: ♭II → i cadence (D major over C♯), the Phrygian resolution, with two steel strikes. */
export function* genObjectiveAll(sampleRate: number, rand: Rand): SoundGenerator {
  const out = allocSamples(sampleRate, 4.4);
  for (const note of [38, 50, 54, 57]) {
    mixAt(out, bowed(sampleRate, midiToFreq(note), 1.4, rand, 0.15), 0, 0.22, sampleRate);
    yield;
  }
  for (const note of [37, 49, 56, 61]) {
    mixAt(out, bowed(sampleRate, midiToFreq(note), 2.8, rand, 0.2), 1.2, 0.24, sampleRate);
    yield;
  }
  mixAt(out, steelHit(sampleRate, rand, 62, 0.5), 0, 0.7, sampleRate);
  mixAt(out, steelHit(sampleRate, rand, 55, 0.7), 1.2, 0.85, sampleRate);
  [61, 64, 68, 73].forEach((note, i) => {
    mixAt(out, ping(sampleRate, rand, midiToFreq(note)), 1.3 + i * EIGHTH, 0.32, sampleRate);
  });
  return out;
}

/** Complete: C♯ major (a Picardy turn out of the mode) in the strings, pings climbing above. */
export function* genComplete(sampleRate: number, rand: Rand): SoundGenerator {
  const out = allocSamples(sampleRate, 6);
  for (const [note, gain] of [
    [37, 1],
    [49, 0.8],
    [56, 0.7],
    [61, 0.7],
    [65, 0.6],
  ] as const) {
    mixAt(out, bowed(sampleRate, midiToFreq(note), 5.2, rand, 0.6), 0, 0.2 * gain, sampleRate);
    yield;
  }
  mixAt(out, steelHit(sampleRate, rand, 55, 0.9), 0, 0.7, sampleRate);
  [61, 65, 68, 73, 77].forEach((note, i) => {
    mixAt(out, ping(sampleRate, rand, midiToFreq(note)), 0.4 + i * EIGHTH * 1.5, 0.34, sampleRate);
  });
  return out;
}

/** Death: a low C♯ / D cluster bowed together and left to sour, under a fading static breath. */
export function genDeath(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 3.8);
  for (const note of [37, 38, 49]) {
    mixAt(out, bowed(sampleRate, midiToFreq(note), 3.6, rand, 0.4), 0, 0.3, sampleRate);
  }
  const hiss = noiseBurst(sampleRate, rand, 3.6, 1.4, { bpFreq: 1100, q: 1.5 });
  mixAt(out, hiss, 0, 0.12, sampleRate);
  return out;
}
