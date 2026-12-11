# 2026-11-29 Name constants and audio internals by their role

## 1. Context

Several values carried names from an unrelated system that happened to share the same number, left over from an
earlier automated rename / de-minify pass:

- `systems/input.ts`: mouse look scale was `audioNoiseFloor`, touch look scale `audioNoiseCeil`, keyboard turn rate
  `audioPitchScale`, gamepad look rate `audioMaxVoices`, touch stick radius `audioMasterHz`.
- `physics/index.ts`: the player step height was `matsDefaultRoughness`, imported from `materials/`.
- `systems/hud/index.ts`: mission pacing (waves, spawns, boarding, title camera) was exported as `hudStrings`, read
  only by `systems/game.ts`.
- `systems/audio.ts`: loop voices kept their smoothed gain / pitch in `viewmodelKnuckleSpread` / `viewmodelPalmWidth`;
  closure helpers were `Os`, `ho`, `Rs`, `zo`, `ya`, `ba`, `fo`, `Hn`, `ln`, `Zo`, `de`, state `Oe`, `bt`, `pn`, `Xe`,
  `$ctx`, ...; and it exported a dead copy of the input constants plus `audioBuses` (nothing imported them).

Tuning one of these looked like tuning another system, which misleads people and coding agents alike.

## 2. Thinking and evaluation

- Pure renames and moves, no behavior change: every value stays numerically identical.
- Renames inside `audio.ts` went through the TypeScript language service (scoped rename), not text replacement, so
  same-spelled locals in other scopes are untouched; oxfmt then rewrapped lines whose names grew.
- Each constant moves to the module that owns it: input tuning stays in `input.ts`, the step height lives in
  `physics/`, mission pacing gets `systems/mission-flow.ts` (it is game data, not HUD copy).
- Rejected for now: renaming every one- and two-letter local in `audio.ts` (several hundred). They are scoped to short
  functions and need per-function reading; left as a follow-up.

## 3. Approach

- `input.ts`: `MOUSE_LOOK_PER_PX`, `TOUCH_LOOK_PER_PX`, `KEY_TURN_RATE`, `PAD_LOOK_RATE`, `STICK_RADIUS_PX`; the
  non-gameplay action set is inlined as `gameFlags`.
- `physics/index.ts`: local `PLAYER_STEP_HEIGHT`; `matsDefaultRoughness` removed from `materials/index.ts`.
- `systems/mission-flow.ts`: `missionFlowDefaults` (was `hudStrings`), imported by `game.ts`.
- `audio.ts`: loop voice fields `audibleTarget` / `audible`, `gainTarget` / `gain`, `pitchTarget` / `pitch`; music
  bed `startTime`; throttles `lastImpactTime`, `lastRicochetTime`, `lastShellBounceTime`, `lastAlertTime`,
  `lastWhizTime`, `lastStingerTime`; state `noop`, `deadLoop`, `liveLoops`, `manualMotorLoops`, `manualMotorActive`, `ambientLoops`,
  `ambientTimers`, `windGust*`, `enemyTracks`, `rankTimer`, `musicBed`, `relayHums`, `lastVariant`, `audioApi`;
  helpers `tickAmbientOneShots`, `trackEnemy`, `untrackEnemy`, `updateSpatialLoops`, `startRelayHums`,
  `cutRelayHum`, `playRifleTail`, `posOf`, `onGameEvent`, `playExtractionStinger`, `renderSelfTest`. Dead export
  bag removed, with the doc line in `keybinds.ts` that referred to it.
- `guards.test.ts`: two source-text guards follow the moves (`boardSeconds` now in `mission-flow.ts`, audio
  registrations via `onGameEvent(GameEvents.…)`).

## 4. Problems and fixes

- None beyond the two guard tests that match source text.

## 5. Verification

- `pnpm typecheck`, `pnpm test` (500/500), `pnpm build` pass.
- Not run: `pnpm test:e2e` (no behavior change; the renamed code paths are covered by `audio.test.ts` and the guards).

## 6. Leftovers

- `audio.ts` still has many short local names (`te`, `he`, `pe`, `ge`, `ye`, ...) inside its functions.
