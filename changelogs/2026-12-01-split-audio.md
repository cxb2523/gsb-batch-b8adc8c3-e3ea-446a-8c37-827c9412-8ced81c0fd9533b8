# 2026-12-01 — Split `src/engine/systems/audio.ts` into types, mixer, radio, and self-test submodules

## Context

`src/engine/systems/audio.ts` had grown to 2,349 lines, bundling all internal audio types and payload parsers, the WebAudio master bus/compressor/reverb routing graph, radio voice/signal queue management, the offline audio self-test harness, and the runtime event/loop/music controller in one file. Following the splits of `math/stubs.ts`, `hud/index.ts`, and `weapon/create.ts`, this PR extracts those four cohesive subsystems into `src/engine/systems/audio/` while preserving `src/engine/systems/audio.ts`'s exact exports (`createAudio`, `createAudioRuntime`) and all `guards.test.ts` invariants.

## Thinking and evaluation

| Option                                                                                                                                                            | Decision     | Reason                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extract `audio/types.ts`, `audio/mixer.ts`, `audio/radio.ts`, and `audio/self-test.ts`, keeping `createAudio` / `createAudioRuntime` + event wiring in `audio.ts` | **Chosen**   | Clean acyclic DAG (`types` -> `mixer` / `radio` / `self-test` -> `audio.ts`), cuts `audio.ts` by 583 lines (2,349 -> 1,766), preserves `guards.test.ts` checks on `systems/audio.ts` (`from './fx-synth'`, `GameEvents.WeaponFire`) untouched, zero caller churn. |
| Move `createAudioRuntime` into `audio/index.ts` and turn `audio.ts` into a barrel                                                                                 | **Rejected** | `guards.test.ts` inspects `./systems/audio.ts` directly for `from './fx-synth'` and `onGameEvent(GameEvents.WeaponFire)`; keeping the runtime event wiring in `audio.ts` avoids unnecessary test churn.                                                           |
| Leave `audio.ts` monolithic                                                                                                                                       | **Rejected** | Mixer routing, radio speech queuing, and offline self-test rendering are self-contained domains that cluttered the runtime event loop.                                                                                                                            |

## Approach

- **`src/engine/systems/audio/types.ts`** (270 lines): Extracted all 18 audio interfaces/types (`SoundDef`, `RuntimeAudio`, `AudioShared`, `ShotOpts`, `AudioPos`, `VoiceBus`, `GainBus`, `Voice`, `AudioBox`, `RenderedClip`, `SynthStep`, `ReadyFn`, `SynthJob`, `LoopPosIn`, `LoopControl`, `LoopVoice`, `MusicLayer`, `MusicBed`, `AudioEnemy`, `TrackState`, `RelayHum`, `AudioEvent`, `SelfTestOpts`), lookup tables (`soundBank`, `eventAliases`, `impactBySurface`, `stepBySurface`, `musicBus`, `DEFAULT_SHOT`, `WEAPON_SHOTS`), and payload parsers (`asEnemy`, `asAudioEvent`, `asRecord`, `readBoxes`, `readPos`, `ctxString`).
- **`src/engine/systems/audio/mixer.ts`** (147 lines): Extracted `createAudioMixer(audioCtx, whenBufferReady)` (master compressor, soft clipper, muffle lowpass, pause fade, 5 gain buses, outdoor/indoor convolver reverb sends, `connectToBus`) plus `setNodePosition` and `makePanner`.
- **`src/engine/systems/audio/radio.ts`** (114 lines): Extracted `createRadioController(radioDsp, getVolume)` encapsulating speech synthesis / DSP radio queueing, pause-hold flushing, and game-state cancellation.
- **`src/engine/systems/audio/self-test.ts`** (207 lines): Extracted `renderAudioSelfTest` (offline 10-second combat render and peak/RMS/NaN audit).
- **`src/engine/systems/audio.ts`** (1,766 lines): Composes the four submodules and retains `createAudio`, `createAudioRuntime`, synth buffer queue, spatial loops, music bed, and `GameEvents` wiring.

## Problems and fixes

1. **Missing type/helper imports after extraction**: `EngineModule` was needed in `audio/types.ts` for `ctxString`, and `SoundDef` / `asRecord` were still needed in `audio.ts` (while `AudioPos` and `MusicLayer` were unused there). Fixed immediately via `tsc --noEmit`.

## Verification

- `pnpm typecheck` (`tsc --noEmit`): passed with 0 errors.
- `pnpm lint` (`oxlint --deny-warnings src e2e scripts build`): 0 warnings, 0 errors across 348 files.
- `pnpm fmt:check` (`oxfmt --check .`): all files formatted.
- `pnpm build` (`tsc --noEmit && vite build`): succeeded cleanly with zero Rollup circular chunk warnings.
- `pnpm test` (`vitest run`): 95/95 test files, 557/557 tests passed (including all 39 `guards.test.ts` checks untouched).
- Not run: Playwright e2e (pure structural split, zero runtime behavior change; covered by CI).

## Leftovers

- Final oversized core file queued for its own PR: `src/engine/systems/game.ts`.
