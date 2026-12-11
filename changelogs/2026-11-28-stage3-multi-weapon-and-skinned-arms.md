# 2026-11-28 — Stage 3: Multi-Weapon Roster, Continuous 3-Bone GPU-Skinned Arms & Staged Reloads

## 1. Context

Stages 1 and 2 (`PR #5`) established Cordon's multi-weapon rig contract (`WeaponRigSpec`), dual-pivot framing, parabolic ADS, dynamic viewmodel FOV, 14-beat reload counter-motion, directional camera impulses, analytic 2-bone arm IK, and 4-pose left-hand morphing—all verified on the single **TR-4 Linesman** carbine. Two major visual and gameplay gaps remained from `docs/viewmodel-and-animation-plan.md`:

- **Segmented IK sleeves**: Stage 2 drove two separate rigid cylinders per arm (`upper` + `lower`), leaving a geometric seam at the elbow and no progressive forearm twist deformation.
- **Single-weapon gameplay**: Players only had the TR-4 carbine, with no weapon switching, no multi-pellet shotgun or fast sidearm, and no staged reload checkpointing when reloads were interrupted by melee or weapon swaps.

## 2. Thinking and Evaluation

Before editing code, we inspected Cordon's WebGPU skinning pipeline (`src/engine/gpu/scene-draw.ts`, `src/engine/gpu/wgsl/scene/common.wgsl`, `src/engine/render/extract.ts`, `src/engine/math/stubs.ts`) and confirmed that the `viewmodel` pass already supports `SkinnedMesh` (`variant === 'skinned'`) and runs `skeleton.update()` after camera/root `updateMatrixWorld()`—requiring **zero WGSL shader changes**.

We also evaluated external glTF weapon/animation bundles versus procedural multi-weapon models built on `model-kit.ts` + `rifleDetail` PBR materials. Staying procedural keeps bundle size minimal (~3–4 KB per firearm), guarantees `VIEW_NEAR` clearance and exact optical-axis sight alignment by construction, and keeps `ReloadPlan` / `Key` tracks plain JSON-friendly data so external clip import can still be layered on later without refactoring.

## 3. Approach

### Continuous 3-Bone GPU-Skinned First-Person Arms

- **`src/engine/systems/weapon/arm-ik.ts`**: Added `forearmUntwistedQuat` to `ArmIkOutput` alongside the wrist-roll-blended `lowerQuat`.
- **`src/engine/systems/weapon/skinned-arm.ts` (new)**: Built `buildSkinnedArmGeometry()` + `createSkinnedArmRig()` creating one continuous lofted sleeve + ribbed cuff `SkinnedMesh` per arm with 3 bones (`upper` shoulder→elbow, `forearm` elbow-plane untwisted, `wrist` elbow-origin with wrist-roll twist). Vertices blend smoothly across the elbow crease (`±4.5 cm`) and twist progressively from elbow (`0%`) to wrist (`100%`), preventing both elbow seam gaps and candy-wrapper pinching.

### Data-Driven 4-Weapon Procedural Roster & Holster/Draw Switching

- **`src/engine/systems/weapon/catalog.ts` (new)**: Defined `WeaponDef`, `WeaponBallistics`, `WeaponAudioProfile`, and `WEAPON_CATALOG` across slots 1–4:
  1. **TR-4 Linesman** (`tr4`, Carbine): 30/150, 720 RPM, Auto/Semi, 26 dmg / 300 m, reflex sight, staged box-mag reload.
  2. **VX-9 Kestrel** (`vx9`, SMG — `smg-model.ts`): 32/192, 960 RPM, Auto/Semi, 19 dmg / 160 m, compact micro reflex sight, fast ADS (`0.12 s`) & 1.22× reload speed.
  3. **M87 Breacher** (`m87`, Pump Shotgun — `shotgun-model.ts`): 6/36, 78 RPM, 8 pellets × 14 dmg / 70 m, animated sliding pump forend (`handle`), ghost-ring + fiber-optic sights, side shell saddle, shell-by-shell interruptible tube reload.
  4. **P12 Sidearm** (`p12`, Pistol — `pistol-model.ts`): 15/75, 420 RPM, Semi, 22 dmg / 110 m, reciprocating steel slide (`bolt`) with empty slide-lock, 3-dot tritium iron sights, ultra-fast holster/draw (`0.12 s / 0.20 s`).
- **`src/engine/systems/weapon/reflex-lens.ts`**: Parameterized `windowPts`, `sightY`, and `lensZ` so both TR-4 and VX-9 share the custom WebGPU reflex reticle shader.
- **`src/engine/systems/weapon/create.ts`**: Refactored `createWeapon()` to instantiate all 4 weapons up front, share the continuous GPU-skinned arms and 4-pose hands, animate dip-and-cant holster / `outBack` draw transitions (`GameEvents.WeaponEquip`), fire multi-pellet buckshot cones, animate post-shot shotgun pump cycles, and scale run mutations (`handfeel.weapon`) proportionally across all 4 weapons.

### Staged Reload Checkpoints & Interruptible Tube Reload

- **`src/engine/systems/weapon/reload-stage.ts` (new)**:
  - Box-mag and pistol weapons save persistent per-weapon checkpoints (`'none' | 'mag_out' | 'mag_in'`) when interrupted by melee or weapon switching, skipping completed steps on resume (`mag_out` resumes straight at pouch fetch with the magwell visibly empty until then; `mag_in` on an empty chamber resumes directly at bolt rack / slide release).
  - Tube-fed shotgun (`m87`) steps shell-by-shell (`enter → shell → pump? → exit`), adding `+1` ammo per seated shell and exiting cleanly right after the current shell seats when Fire or ADS is pressed.

### Controls, HUD, Audio, Pickups, Showcase & 8-Locale Copy

- **`src/engine/systems/keybinds.ts` & `src/engine/systems/input.ts`**: Bound `Digit1`–`Digit4` (`slot1`–`slot4`), `KeyQ` (`lastWeapon`), and debounced mouse wheel cycling (`weaponNext` / `weaponPrev`).
- **`src/engine/systems/hud/index.ts` & `src/engine/styles/game.css`**: Added compact 4-slot weapon strip (`.h-slots`) below the bottom-right fire-mode line (zero per-frame DOM churn via `slotsKey` cache) and displayed `ui.firePump` for pump shotguns.
- **`src/i18n/locales/*.ts`**: Added idiomatic `ui.firePump` translations across all 8 locales (`en`, `zh-CN`, `ja`, `es`, `pt`, `ko`, `de`, `fa`).
- **`src/engine/systems/audio.ts` & `src/engine/core/events.ts`**: Added `GameEvents.WeaponEquip`, per-weapon gunshot pitch/gain scaling, and per-weapon reload pitch scaling using the existing procedural synth bank.
- **`src/engine/systems/pickups.ts` & `src/engine/context.ts`**: Exposed `maxReserve` per weapon so ammo crates scale accurately for SMG (192), shotgun (36), and pistol (75) while topping up holstered reserves proportionally.
- **`src/engine/systems/weapon/showcase.ts`**: Added `?wgun=tr4|vx9|m87|p12` inspection query support.

## 4. Problems and Fixes

- **`noPropertyAccessFromIndexSignature` in `reload-stage.ts` / `reload-stage.test.ts`**: Accessing `prefired.fresh` / `prefired.magout` on `Record<string, number>` triggered TS4111; switched to bracket notation (`prefired['fresh']`).
- **Typed `AudioEvent` & `PickupHost` local interfaces**: `audio.ts` and `pickups.ts` declare local strict interfaces for event payloads and `ctx.weapon`. Added `shotPitch`, `shotGain`, `reloadPitch` to `AudioEvent` and `maxReserve` to `PickupHost['weapon']` + `WeaponApi`.
- **Per-weapon ammo pickup cap mismatch (`pickups.ts`)**: `pickups.ts` previously compared `weapon.reserve` directly against TR-4's `handfeel.weapon.reserve` (`150`), which would either block VX-9 (`192`) pickups or allow overfilling M87 (`36`). Fixed by computing need ratios relative to `weapon.maxReserve ?? handfeel.weapon.reserve`.

## 5. Verification

- `pnpm typecheck` (`tsc --noEmit`): **PASS** (0 errors).
- `pnpm test` (Vitest): **85 / 85 test files passed (492 / 492 tests)**, including new suites `skinned-arm.test.ts` (2 tests), `catalog.test.ts` (2 tests verifying all 4 procedural weapon models clear `VIEW_NEAR = 0.01 m` at idle & ADS), `reload-stage.test.ts` (4 tests), updated `keybinds.test.ts` (5 tests), 8-locale `messages.test.ts` (5 tests), `guards.test.ts` (39 tests), and `spike-diag.test.ts` (5 tests).
- `pnpm build` (`tsc --noEmit && vite build`): **PASS** (515 modules, 5.94 s).
- `oxfmt --check` on all Stage 3 touched files: **PASS** (note: `src/i18n/locale.ts` and `src/i18n/messages.test.ts` had pre-existing formatting drift from PR #4 and were intentionally left untouched in this feature PR).
- Not verified in this headless VM: interactive live WebGPU browser visual verification of the 3 new weapon silhouettes, continuous skinned elbow deformation, and pump/slide timing.

## 6. Leftovers

- Recommend an interactive WebGPU playtest pass (`?show=weapon&wgun=vx9|m87|p12` and live combat) to fine-tune VX-9 / M87 / P12 grip alignment, recoil feel, and skinned sleeve crease shading.
- Future optional work beyond Stage 3: external glTF/JSON hero animation clip importer (our `ReloadPlan` / `Key` tracks remain plain JSON-compatible data), per-weapon dedicated synth voices in `fx-synth`, and optional weapon unlock/loadout selection UI.
