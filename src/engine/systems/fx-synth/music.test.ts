import { describe, expect, it } from 'vitest';
import { createRng } from './dsp';
import {
  genMusicBed,
  genMusicCello,
  genMusicPerc,
  genMusicPulse,
  genMusicSignal,
  MUSIC_CONFIG,
  SIGNAL_MOTIF,
} from './music';

const run = (gen: Generator<unknown, Float32Array | readonly Float32Array[], unknown>) => {
  let r = gen.next();
  while (!r.done) r = gen.next();
  const v = r.value;
  return Array.isArray(v) ? (v as readonly Float32Array[]) : [v as Float32Array];
};

// Rendering the 20 s stereo bed takes a few seconds; render once and share it
const SR = MUSIC_CONFIG.sampleRate;
let bedCache: readonly Float32Array[] | null = null;
const bed = (): readonly Float32Array[] => (bedCache ??= run(genMusicBed(SR, createRng(3))));
const SLOW = { timeout: 30_000 };

// C♯ Phrygian pitch classes: C♯ D E F♯ G♯ A B
const PHRYGIAN = new Set([1, 2, 4, 6, 8, 9, 11]);

describe('score', () => {
  it('is 7/8 at 84 BPM, eight bars per loop', () => {
    expect(MUSIC_CONFIG.beatsPerBar).toBe(7);
    expect(MUSIC_CONFIG.bar).toBeCloseTo((60 / 84 / 2) * 7, 9);
  });

  it('keeps every stem on the same loop grid', SLOW, () => {
    const sr = MUSIC_CONFIG.sampleRate;
    const full = Math.round(MUSIC_CONFIG.bar * MUSIC_CONFIG.loopBars * sr);
    const rand = createRng(7);
    for (const ch of bed()) expect(ch.length).toBe(full);
    for (const gen of [genMusicPulse(sr), genMusicCello(sr, rand), genMusicSignal(sr, rand)]) {
      for (const ch of run(gen)) expect(ch.length).toBe(full);
    }
    const [perc] = run(genMusicPerc(sr, rand));
    expect(full % perc!.length).toBe(0);
  });

  it('plays a motif in C♯ Phrygian with the ♭2 (D) sinking to C♯, not the old D-minor call', () => {
    for (const [note] of SIGNAL_MOTIF) expect(PHRYGIAN.has(note % 12)).toBe(true);
    expect(SIGNAL_MOTIF.slice(0, 4).map(([n]) => n)).toEqual([64, 62, 64, 61]);
    expect(SIGNAL_MOTIF.map(([n]) => n)).not.toEqual(expect.arrayContaining([62, 69, 70, 65]));
  });

  it('renders finite, non-silent stems', SLOW, () => {
    const [left] = bed();
    let peak = 0;
    for (const x of left!) {
      expect(Number.isFinite(x)).toBe(true);
      peak = Math.max(peak, Math.abs(x));
    }
    expect(peak).toBeGreaterThan(0.05);
  });
});
