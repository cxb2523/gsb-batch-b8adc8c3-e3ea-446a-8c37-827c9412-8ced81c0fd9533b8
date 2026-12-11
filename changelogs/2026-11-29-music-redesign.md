# 2026-11-29 A score of Cordon's own

## 1. Context

The owner reported that Cordon's music sounds very close to Saltline, the game it grew out of, and could be read as
copied. Checked in code: the same key (D minor aeolian), the same 100 BPM 8-bar 4/4 loop, the same i–VI–iv–v
progression family, the same layer set (saw-pad drone, bass ostinato, kick/tom/hat percussion, brass, bell motif) and
the same motif notes (D4 A4 B♭4 F4 / D4 A4 C5 G4). Stingers were D-minor brass and bells.

## 2. Thinking and evaluation

How interactive scores are built (Wwise / FMOD-style practice, in procedural form):

- **Vertical layering**: stems on one loop grid, mixed by an intensity value (kept: it suits procedural rendering).
- **Horizontal timing**: mix changes land on bar lines and stingers on the beat instead of fading at arbitrary
  moments (added).
- **Identity** comes from key/mode, meter, instrumentation and motif, so all four change at once:
  - C♯ Phrygian (the ♭2 gives a tense, foreign colour for a quarantined harbour), 84 BPM in 7/8 grouped 2+2+3
    (an uneven, limping pulse);
  - progression around the Phrygian ♭II: C♯5 · Dmaj7 · Bm(add9) · A/C♯;
  - instruments with nothing in common with the old set: radio-static bed with a sub drone and a high "wire" tone,
    metallic FM pulse, struck-steel percussion (container / rail modes), a bowed cello-like voice (additive,
    body formants, vibrato, bow noise), a radio-ping motif;
  - motif E–D–E–C♯ (the mode's ♭2 sinking home), answered A–G♯–A–E;
  - stingers in the new language: objective ends unresolved on the ♭2, all-objectives is the ♭II → i cadence,
    completion turns to C♯ major, death is a low C♯/D cluster.
- Rejected: re-voicing the old material (still recognisably the same piece); audio assets (the game is procedural).

## 3. Approach

- `systems/fx-synth/music.ts` (new): theme constants (`MUSIC_CONFIG`), voices (`fmPluck`, `bowed` — one sin/cos per
  sample, harmonics by complex rotation to keep boot synthesis cheap — `steelHit`, `ping`), five stems
  (`music_bed`, `music_pulse`, `music_perc`, `music_cello`, `music_signal`) and four stingers.
- `fx-synth/ambience-music.ts`: old music, motif and stinger code removed; `bank.ts` registers the new stems.
- `systems/audio.ts`: new stem mix per state (calm keeps bed + motif; tension adds pulse and cello; combat adds steel
  and drops the motif); mix targets latch on bar lines (a game-state change answers at once); objective,
  all-objectives and completion stingers wait for the next eighth note.

## 4. Problems and fixes

- First motif (E–F–E–C♯) used F, which is not in C♯ Phrygian; the new mode test caught it. Now E–D–E–C♯.
- Review: the bed's band-pass sweep re-drew a random phase every 32 samples (zipper hops, not a slow sweep); the hiss
  swells and the wire tone were not periodic in the 20 s loop (≈2 dB step at the seam). Phase now drawn once, swells at
  3 and 7 per loop, wire rounded to whole cycles.
- Bar-line latching delayed combat by up to a bar: a rise of more than 0.3 intensity now re-targets at once.

## 5. Verification

- `music.test.ts`: 7/8 at 84 BPM, every stem on one loop grid, motif in C♯ Phrygian and not the old call, stems
  finite and non-silent. `fx-synth.test.ts` baseline hash moved from the old motif to `music_signal`.
- Browser: score starts after Deploy (`audio.debug().music === true`); total boot synthesis 821 ms vs 961 ms on main
  (one sample each, same machine).
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (512/512).
- **Not verified by ear in this session**: mix balance and taste need a listening pass.

## 6. Leftovers

- Per-level variations of the theme (transposed / re-orchestrated per map) and dedicated hold / escape sections.
