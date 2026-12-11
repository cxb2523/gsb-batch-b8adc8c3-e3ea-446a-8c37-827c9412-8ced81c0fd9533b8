# 2026-11-28 — Tactical Radio DSP, Encrypted Comms Signal & Neural Voice Ranking

## 1. Context

Cordon's radio system previously sent raw browser `SpeechSynthesis` utterances framed only by two static `radio_squelch` one-shots (`src/engine/systems/audio.ts`, `src/i18n/voice.ts`). Because `SpeechSynthesis` cannot route into Web Audio, the completely dry, unranked system voice (forced globally to `pitch: 0.82, rate: 1.08`) clashed sharply against the dark rainy-harbour spatial audio mix and sounded robotic across platforms.

## 2. Thinking and Evaluation

We evaluated two options:

1. **Offline pre-generated `.opus` voice packs + Web Audio radio DSP**: Highest voice realism (~250 KB/locale lazy-loaded), but adds binary audio assets to maintain across 8 locales whenever copy changes.
2. **Zero-asset Web Audio radio DSP + procedural encrypted tactical signal + neural-ranked browser TTS + pre-wired `AudioBuffer` clip slot (chosen)**: Preserves Cordon's 0 KB procedural audio architecture and 120 FPS budget while eliminating robotic TTS dissonance immediately and keeping a drop-in `playRadioClip(buffer, mood)` path for optional future `.opus` packs.

## 3. Approach

- **`src/engine/systems/radio-dsp.ts` (new)**:
  - Built a Web Audio radio processing chain (`320 Hz HPF → 2.95 kHz LPF → 1.55 kHz +4.5 dB presence → soft asymmetric WaveShaper saturation`) shared by procedural signals and future pre-recorded clips (`playClip(buffer, mood)`).
  - Added a live pink/VHF carrier noise bed gated smoothly on active transmissions (`0 → target → 0`, zero idle CPU), mood-aware two-stage PTT mic-key open/close cues, and `pulseInterference()` triggered on `GameEvents.Thunder` and `GameEvents.PlayerHit`.
  - Added procedural encrypted tactical comms (`playSignal(text, mood)`) deriving clause- and punctuation-paced vocal-formant filtered pulses + breathy noise bursts across Latin and CJK/Arabic text.
- **`src/i18n/voice.ts`**:
  - Upgraded `matchVoice()` from naive first-match `voices.find()` to quality-ranked `scoreVoice()` prioritizing neural/natural voices (`Natural`, `Neural`, `Online`, `Enhanced`, `Premium`, `Google`, `Siri`) and penalizing legacy concatenative/novelty engines while preserving strict `preferred locale → English fallback`.
  - Replaced global `pitch: 0.82` with mood-calibrated prosody (`briefing`, `tactical`, `urgent`, `fatal`) tuned separately for neural vs legacy voices.
- **`src/engine/systems/audio.ts`**:
  - Routed `radioDsp` into `pauseFadeGain` (bypassing damage `muffleFilter` like an in-ear tactical headset while respecting pause and master volume).
  - Added smooth live audio ducking (`radioDuck`) attenuating music and storm ambience during active radio transmissions.
  - Updated `setVoice(mode)` to support `'signal' | 'voice' | 'off'` (plus legacy booleans) and exposed `playRadioClip(buffer, mood)`.
- **`src/engine/systems/hud/index.ts`, `radio-chatter.ts`, `game.ts` & `src/i18n/locales/*.ts`**:
  - Tagged mission and chatter lines with situational `RadioMood` (`briefing`, `tactical`, `urgent`, `fatal`).
  - Upgraded Settings → **Radio voice** to a 3-way segmented control (`Signal` / `Voice` / `Off`, defaulting to `Signal` with clean migration from legacy boolean settings) and added `ui.radioSignal` / `ui.radioSpeech` across all 8 locales.

## 4. Problems and Fixes

- **`GameHud.radio` strict signature in `game.ts`**: Added optional `mood` to `GameHud['radio']` alongside `hud/index.ts` and `radio-chatter.ts` so TypeScript's `exactOptionalPropertyTypes` stays clean.
- **`RuntimeAudio` / headless mock `AudioContext` compatibility in `radio-dsp.ts`**: Accepted `BaseAudioContext` instead of `AudioContext`, and guarded optional `BiquadFilterNode.gain` / `Q` params plus carrier `AudioParam` scheduling in `createRadioDsp` so lightweight mock contexts in `audio.test.ts` work cleanly.
- **Legacy settings migration (`cordon.settings.v1`)**: `normalizeRadioMode()` maps legacy `voice: false` to `'off'` and legacy `voice: true` / missing to `'signal'` without breaking saved user settings.

## 5. Verification

- `pnpm typecheck` (`tsc --noEmit`): **PASS**.
- `pnpm test` (Vitest): **87 / 87 test files passed (499 / 499 tests)**, including new `radio-dsp.test.ts`, expanded `voice.test.ts` (neural voice ranking), `audio.test.ts`, 8-locale `messages.test.ts`, `radio-gate.test.ts`, and `guards.test.ts`.
- `pnpm build` (`tsc --noEmit && vite build`): **PASS** (`516 modules transformed`, main chunk `728.74 kB` / `264.39 kB` gzip).
- Not verified in this headless VM: interactive live browser listening of the encrypted signal cadence, carrier hiss balance, and thunder EMI crackle levels.

## 6. Leftovers

- Recommend an interactive listening pass in-browser across `Signal` and `Voice` modes during a rainstorm firefight to fine-tune carrier hiss level (`0.065–0.14`) and encrypted formant loudness against gunfire.
- Future optional enhancement: drop pre-generated `.opus` voice clips per locale into `audio.playRadioClip(buffer, mood)` to leverage the existing 320 Hz–2.95 kHz Web Audio radio filter chain.
