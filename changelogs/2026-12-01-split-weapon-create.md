# 2026-12-01 — Split `src/engine/systems/weapon/create.ts` into setup/rig/builder submodules

## Context

`src/engine/systems/weapon/create.ts` was 2,419 lines long, combining weapon tuning constants and interfaces, procedural PBR material creation, detached trigger/support hand morphing and 3-bone GPU-skinned arm IK setup, per-weapon mesh/attachment/reload-plan instantiation, and the runtime firing/reloading/animation loop (`updateWeapon`). Following the splits of `math/stubs.ts` and `hud/index.ts`, this PR extracts the self-contained setup, rig, and builder layers into cohesive sibling modules under `src/engine/systems/weapon/` with zero behavior change and zero caller churn.

## Thinking and evaluation

| Option                                                                                                                                             | Decision     | Reason                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extract `constants.ts`, `materials.ts`, `arm-rig.ts`, and `instance-builder.ts` while keeping runtime weapon state & `updateWeapon` in `create.ts` | **Chosen**   | Forms an acyclic DAG (`constants` -> `materials` -> `arm-rig` -> `instance-builder` -> `create`), trims `create.ts` by 638 lines (2,419 -> 1,781), preserves all `guards.test.ts` invariants on `create.ts`, and keeps `createWeapon`'s export surface unchanged. |
| Also split `updateWeapon` into separate reload/recoil/sway updaters in the same PR                                                                 | **Deferred** | `updateWeapon` mutates 20+ spring/reload/equip closure locals in lockstep; keeping the hot runtime loop intact guarantees zero animation/handfeel regressions.                                                                                                    |
| Leave `weapon/create.ts` monolithic                                                                                                                | **Rejected** | Scrolling past ~700 lines of materials, hand morph tables, and weapon-catalog instantiation slowed down every weapon-feel or reload edit.                                                                                                                         |

## Approach

- **`src/engine/systems/weapon/constants.ts`** (93 lines): Extracted tuning constants (`SELECTOR_ANGLE`, `SEMI_QUEUE_SEC`, `FIRE_MODE_KEY`, `readFireMode`, `MELEE_CONTACT_SEC`, `MELEE_TOTAL_SEC`, `recoilSprings`, `geomAttr`, `FOREARM_HANG`, `WRIST_LIFT`, `MASS`, `RECOIL_FEEL`, `HOLD_TRANSFER`, `RACK_SPRING`, `TRACER_EVERY`) and internal interfaces (`WeaponSlotSummary`, `BuiltWeapon`, `EquipAnim`).
- **`src/engine/systems/weapon/materials.ts`** (127 lines): Extracted `makeWeaponMesh`, `WeaponMaterials`, and `createWeaponMaterials(mats)`.
- **`src/engine/systems/weapon/arm-rig.ts`** (355 lines): Extracted `createWeaponArmRig` (trigger finger morph, 4-pose support hand morph, 3-bone GPU-skinned left/right arm IK, `handTris` count) plus pure camera-space framing helpers (`supportForearm`, `palmGripOffset`, `handPoseAt`, `presentFor`).
- **`src/engine/systems/weapon/instance-builder.ts`** (198 lines): Extracted `buildWeaponInstance` (per-weapon mesh assembly, markings, reflex lens, reload plan generation).
- **`src/engine/systems/weapon/create.ts`** (1,781 lines): Composes the four submodules and retains the runtime state machine (`resetWeapon`, `startReload`, `fireShot`, `updateMelee`, `updateWeapon`) and public exports (`createWeapon`, `weaponModule`).

## Problems and fixes

1. **Arm/hand triangle count & `_weaponToCam` visibility**: After extracting `createWeaponArmRig`, `create.ts` still referenced `triggerPalm`, `indexOpen`, `supportPalm`, `leftArm`, `rightArm` for its startup triangle-count log, plus `_weaponToCam` for `localToWorld`. Exposed `handTris` from `WeaponArmRig` and gave `create.ts` its own `_weaponToCam` scratch `Matrix4`.

## Verification

- `pnpm typecheck` (`tsc --noEmit`): passed with 0 errors.
- `pnpm lint` (`oxlint --deny-warnings src e2e scripts build`): 0 warnings, 0 errors across 348 files.
- `pnpm fmt:check` (`oxfmt --check .`): all files formatted.
- `pnpm build` (`tsc --noEmit && vite build`): succeeded cleanly with zero Rollup circular chunk warnings.
- `pnpm test` (`vitest run`): 95/95 test files, 557/557 tests passed (including all 39 `guards.test.ts` checks without modification).
- Not run: Playwright e2e (pure structural split, zero runtime behavior change; covered by CI).

## Leftovers

- Next oversized core files queued for separate PRs: `src/engine/systems/audio.ts` and `src/engine/systems/game.ts`.
