# 2026-12-01 — Split `src/engine/systems/game.ts` into types, debrief, and ordnance submodules

## Context

`src/engine/systems/game.ts` was 2,158 lines long, mixing all mission/host TypeScript interfaces and tuning constants, debrief/grading/records formatting helpers, projectile grenade and EMP ordnance simulation, and the main mission state machine (`createGame`) in one file. Completing the core-file modularization series (`math/stubs.ts`, `hud/index.ts`, `weapon/create.ts`, `audio.ts`), this PR extracts the three self-contained layers into `src/engine/systems/game/` with zero behavior change and zero caller churn.

## Thinking and evaluation

| Option                                                                                                                            | Decision     | Reason                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extract `game/types.ts`, `game/debrief.ts`, and `game/ordnance.ts`, keeping the mission state machine (`createGame`) in `game.ts` | **Chosen**   | Clean acyclic DAG (`types` -> `ordnance`, `debrief` -> `game.ts`), cuts `game.ts` by 399 lines (2,158 -> 1,759), preserves every `guards.test.ts` invariant on `systems/game.ts` untouched, and keeps `createGame`'s export surface unchanged. |
| Also split wave spawning / relay objectives / hold extraction out of `createGame` in the same PR                                  | **Deferred** | Those routines share mutable `run` state, `hud`, `menus`, and `mastFight` across tight event callbacks; splitting pure types, debrief formatters, and self-contained ordnance first delivers clean modularity with zero state-transition risk. |
| Leave `game.ts` monolithic                                                                                                        | **Rejected** | Scrolling past 200 lines of host interfaces and 170 lines of grenade/EMP ballistics cluttered mission-flow maintenance.                                                                                                                        |

## Approach

- **`src/engine/systems/game/types.ts`** (192 lines): Extracted all 13 internal interfaces (`GamePost`, `RelayObj`, `CineNode`, `GameSpawn`, `GamePlayer`, `GameLevel`, `Marker`, `GameHud`, `GameInput`, `GameEnemy`, `GameEnemies`, `GrenadeHost`, `GameHost`, `RunRelay`) and mission/mutation tuning constants (`SPAWN_MAX_DIST`, `GLASS_HEALTH`, `GLASS_DAMAGE`, `SWARM_SPOTTER_HP`, `PATROL_ELITES`, `DOWNPOUR_STEP_GAIN`, `DIRECTOR_NEAR_M`, `EXTRA_MAG_ROUNDS`, `MED_POUCH_HEALTH`, `GRIP_SPREAD`).
- **`src/engine/systems/game/debrief.ts`** (71 lines): Extracted pure debrief formatting helpers (`mutationNames`, `scoreInfo`, `gradeLetters`, `ratingLabel`, `bestInfo`, `debriefTakeaway`).
- **`src/engine/systems/game/ordnance.ts`** (198 lines): Extracted `createOrdnanceController(ctx, player)` encapsulating active projectile tracking (`flying`), `launchGrenade`, `updateGrenades`, `throwEmp`, `empBlast`, `clearGrenades`, and `removeGrenadeMesh`.
- **`src/engine/systems/game.ts`** (1,759 lines): Composes the three submodules and retains `createGame` and its mission/relay/hold/extraction state machine.

## Problems and fixes

1. **Multi-declarator constant exports**: `GLASS_DAMAGE`, `SWARM_SPOTTER_HP`, `PATROL_ELITES`, `DOWNPOUR_STEP_GAIN`, `MED_POUCH_HEALTH`, and `GRIP_SPREAD` were part of comma-separated `const` statements in `game/types.ts`; added them to `game.ts`'s import list along with `EMP`, `GRENADE`, `RecordOutcome`, and `ChallengeId`, and imported `MastLevel` / `createMastFight` types into `game/types.ts`.

## Verification

- `pnpm typecheck` (`tsc --noEmit`): passed with 0 errors.
- `pnpm lint` (`oxlint --deny-warnings src e2e scripts build`): 0 warnings, 0 errors across 347 files.
- `pnpm fmt:check` (`oxfmt --check .`): all files formatted.
- `pnpm build` (`tsc --noEmit && vite build`): succeeded cleanly with zero Rollup circular chunk warnings.
- `pnpm test` (`vitest run`): 95/95 test files, 557/557 tests passed (including all 39 `guards.test.ts` checks untouched).
- Not run: Playwright e2e (pure structural split, zero runtime behavior change; covered by CI).

## Leftovers

- All five 2,000+ line core files in `src/engine/` (`math/stubs.ts`, `systems/hud/index.ts`, `systems/weapon/create.ts`, `systems/audio.ts`, `systems/game.ts`) have now been decomposed into dedicated PRs.
