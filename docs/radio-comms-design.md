# Tactical Radio & Voice System Overhaul

## 1. Root-Cause Diagnosis

Cordon's previous radio system played raw browser `SpeechSynthesis` utterances framed only by two static `radio_squelch` one-shots (`src/engine/systems/audio.ts`, `src/i18n/voice.ts`):

1. **Dry voice outside Web Audio**: `SpeechSynthesis` cannot route into a `Web Audio` graph, so clean dry speech clashed harshly against the rainy harbour ambience, thunder, and spatial gunfire.
2. **Unranked voice selection & crushed pitch**: `matchVoice()` picked the first `SpeechSynthesisVoice` matching the locale tag—frequently hitting legacy concatenative voices—and forced a flat `pitch: 0.82, rate: 1.08` across all locales, creating robotic voice-changer artifacts on neural and CJK voices.
3. **No live radio bed or environmental coupling**: No carrier hiss during transmission, no music/ambience ducking, and no interference from lightning strikes or incoming damage.
4. **Uniform emotional delivery**: Mission briefings, ambush warnings, low-health cues, and death sign-offs all shared identical pacing and tone.

## 2. Architecture (Zero External Assets + Ready for Future Pre-Recorded Clips)

### A. Web Audio Radio DSP & Encrypted Tactical Comms (`src/engine/systems/radio-dsp.ts`)

A dedicated zero-asset Web Audio radio channel (`createRadioDsp`) sits in the audio graph and provides:

- **Full radio filter chain** (`320 Hz HPF → 2.95 kHz LPF → 1.55 kHz +4.5 dB presence → soft WaveShaper saturation → DynamicsCompressor`) shared by both procedural encrypted signals and a `playClip(AudioBuffer)` entry point ready for optional future `.opus` voice packs.
- **Live carrier noise bed & interference**: Band-limited carrier hiss + subtle 60 Hz hum + crackle bursts that ramp smoothly during transmissions (`0 → target → 0` with zero idle CPU), plus `pulseInterference()` triggered on `GameEvents.Thunder` and `GameEvents.PlayerHit`.
- **Two-stage PTT & squelch tails**: Mood-aware mic-key open click / alert double-chirp and descending squelch tail close.
- **Encrypted Tactical Comms Signal (`signal` mode)**: Formant-shaped filtered noise & low-chest harmonic syllables paced from the subtitle's clauses and punctuation, routed through the radio distortion chain—delivering cold industrial tactical comms (_Half-Life / Dead Space / Stalker_ atmosphere) with **0 KB external assets** and **100% consistency across all 8 locales and OSes**.
- **Live Audio Ducking (`audio.ts`)**: While a transmission is active, music and outdoor rain/wind smoothly duck so comms remain crisp without blaring.

### B. Smart Neural Voice Scoring & Situational Prosody (`src/i18n/voice.ts`)

- Replaces first-match `voices.find()` with `scoreVoice()` prioritizing high-quality neural voices (`Natural`, `Neural`, `Online`, `Enhanced`, `Premium`, `Google`, `WaveNet`, `Siri`) and penalizing legacy concatenative/novelty voices (`Compact`, `eSpeak`, `Zarvox`, etc.) while keeping the strict `preferred locale → English fallback` guarantee.
- Replaces global `pitch: 0.82` with mood-driven prosody (`briefing`, `tactical`, `urgent`, `fatal`) calibrated separately for neural vs legacy voices.

### C. Three-Mode Settings Control & Mood Tagging

- Settings → **Radio voice** upgrades from a boolean toggle to a 3-way segmented control across all 8 locales:
  - **`Signal`** (`'signal'`, default): Procedural encrypted tactical radio comms + live carrier/ducking/thunder interference.
  - **`Voice`** (`'voice'`): Neural-scored browser TTS + live carrier/ducking/thunder interference + mood prosody.
  - **`Off`** (`'off'`): Subtitles only.
- Existing `cordon.settings.v1` boolean values migrate cleanly (`false → 'off'`, `true → 'signal'`).
