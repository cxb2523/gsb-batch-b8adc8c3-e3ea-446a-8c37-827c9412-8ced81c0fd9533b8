# 2026-11-28 — Viewmodel Framing, Reload Counter-Motion, 2-Bone Arm IK & 4-Pose Hands

## 1. Context

After merging the full-project audit and optimization work (`PR #3`), first-person weapon holding and reload animations still felt noticeably stiff compared to modern AAA FPS titles (_Modern Warfare 2019–MWIII_, _Battlefield_, _Apex Legends_, _Escape from Tarkov_):

- **Rigid wrist-welded sleeves**: `hand-model.ts` extruded short fixed sleeve stubs along a constant palm-local vector. Any wrist rotation during reloads, bolt racking, or sprinting swung the entire forearm tube rigidly through space.
- **Receiver-origin rotation**: `create.ts` applied recoil, look sway, walk bob, sprint tilt, and ADS cant around `root` (receiver origin) instead of a shoulder/grip fulcrum, making the carbine feel floaty.
- **Linear ADS & fixed viewmodel FOV**: `viewCamera.fov` remained static at `54°` while the world camera zoomed during ADS, and ADS interpolation moved along a straight line with no parabolic lift or transient cant.
- **Frozen rifle & uniform reload pacing**: `reload-anim.ts` gave the tactical reload rifle track only 4 keys (`0 → grip (hold) → slap> (hold) → end`), leaving the rifle nearly motionless for ~1.5 s while the left hand slid along uniform-speed Catmull-Rom segments.
- **Only 2 support-hand poses & isotropic shake**: magazine slap and charging-handle rack reused the beer-can magazine grip or handguard grip, and reload cues only triggered random `player.addShake()` instead of directional camera impulses.

Because Cordon plans to expand into a **multi-weapon roster** (assault rifles, SMGs, shotguns, sidearms), we first documented a 3-stage multi-weapon architecture in `docs/viewmodel-and-animation-plan.md`, then implemented **Stage 1** and **Stage 2** on top of a reusable rig contract.

## 2. Thinking and Evaluation

We evaluated three implementation paths:

1. **Tweak keyframe constants in `reload-anim.ts` and `viewmodel.ts` only**: lowest risk, but would leave rigid wrist tubes, receiver-origin rotation, and fisted slaps intact, and would not prepare for multi-weapon expansion. Rejected.
2. **Jump directly to external glTF skinned arms + animation clips**: high visual ceiling, but introduces an asset authoring pipeline, external binary bloat, and slower iteration before the procedural feel and multi-weapon socket contract are proven. Deferred to **Stage 3**.
3. **3-stage procedural + modular rig architecture (chosen)**:
   - **Stage 1**: Standardize `WeaponRigSpec` sockets/poses/FOV, split `root` and `pivotGroup` (dual-pivot), add parabolic ADS + dynamic viewmodel FOV + footstep-impact figure-8 bob, upgrade `reload-anim.ts` with per-segment easing (`snappy`, `outBack`, `inOut`, `anticipation`) + full rifle counter-motion + directional camera impulse cues, and add second-order camera impulse springs (`player.addCameraImpulse`).
   - **Stage 2**: Add a zero-allocation analytic 2-bone arm IK solver (`arm-ik.ts`) driving detached camera-space upper-arm/forearm sleeves (`buildArmSegment`), and expand the support hand to 4 identical-topology poses (`SUPPORT_HAND`, `SUPPORT_MAG_HAND`, `SUPPORT_SLAP_HAND`, `SUPPORT_RACK_HAND`) blended smoothly via a dedicated `handPose` track.
   - **Stage 3 (future)**: GPU-skinned continuous arm mesh using the same `arm-ik.ts` solver, `WeaponDef` multi-weapon registry, and staged reload canceling.

## 3. Approach

### Multi-Weapon Rig Contract & Dual-Pivot Framing (Stage 1)

- **`src/engine/systems/weapon/rig-spec.ts` (new)**: Defined `WeaponRigSpec`, `WeaponPoseSpec`, and `TR4_RIG_SPEC` (`pivot: [0, -0.062, 0.035]`, hip-fire framing `idle`, `ads`, low-across-chest tactical `sprint`, `viewFovHip: 56`, `viewFovAds: 44`, standardized weapon sockets).
- **`src/engine/systems/weapon/viewmodel.ts`**: Bound `viewmodelIdlePose`, `viewmodelSightPose`, and `viewmodelAimPose` directly to `TR4_RIG_SPEC` as single source of truth.
- **`src/engine/systems/weapon/create.ts`**:
  - Introduced dual-pivot hierarchy: `root` (camera-space translation + base idle/reload orientation so `present()` framing math stays exact) → `pivotGroup` (at `+rigSpec.pivot`, receiving all procedural feel rotations: recoil, sway, jump/land, bump, sprint tilt, figure-8 bob, parabolic ADS cant, melee, inspect) → `weaponBody` (at `-rigSpec.pivot`, holding all rifle meshes and hands). At full ADS with neutral springs, `weaponBody` aligns pixel-perfectly with `root`.
  - Synced `ctx.viewCamera.fov` smoothly from `viewFovHip` (`56°`) to `viewFovAds` (`44°`) as `adsE` rises (calling `updateProjectionMatrix()` only when delta > `0.02°`).
  - Added parabolic ADS arc (`4 * adsE * (1 - adsE)`) driving a slight dip (`-8 mm`) and transient inward roll cant (`-0.095 rad`), plus a cheek-weld settle impulse on ADS arrival.
  - Added footstep-impact pulses on each `bobPhase` half-cycle (`Math.floor(bobPhase / Math.PI)`) injecting subtle downward `jY` and alternating roll `kR` kicks alongside figure-8 sway.

### Reload Curves, Counter-Motion & Directional Camera Impulses (Stage 1)

- **`src/engine/systems/player.ts`** & **`src/engine/systems/weapon/types.ts`**: Added second-order damped camera impulse springs (`camImpP`, `camImpY`, `camImpR`) exposed via `player.addCameraImpulse(pitch, yaw, roll)` respecting `motionScale()`. Impulses modulate rendered camera pitch/yaw/roll without mutating `player.forward`, preserving exact aim direction.
- **`src/engine/systems/weapon/reload-anim.ts`**:
  - Added optional `ease?: 'hermite' | 'snappy' | 'outBack' | 'inOut' | 'anticipation'` to `Key` with `shapeFactor()` in `sampleKeys()` while preserving exact key passage and default Catmull-Rom Hermite compatibility.
  - Expanded both `tactical` and `empty` `rifle` tracks to 14 keyed counter-motion beats (support release dip, showWell overshoot, mag-out tug & unload pop, expectant pouch sway, tip meet, lock-in upward jolt, palm-slap kick, charging-handle rearward spring tension & forward battery slam, return `outBack` settle).
  - Added `handPose` weight track (`[wMag, wSlap, wRack]`) and ordered directional `camCues` synced to reload beats.

### Analytic 2-Bone Arm IK & 4-Pose Support Hand (Stage 2)

- **`src/engine/systems/weapon/arm-ik.ts` (new)**: Zero-allocation law-of-cosines 2-bone arm IK solver (`solveArmIk`, `DEFAULT_ARM_IK`, `createArmIkOutput`) anchoring upper-arm and forearm sleeves to camera-space shoulders (`±0.23, -0.27, +0.08`), bending elbows toward outward/downward anatomical pole vectors, and blending forearm pronation/supination twist (`twistWeight`) toward the back-of-palm vector.
- **`src/engine/systems/weapon/hand-model.ts`**:
  - Added optional `includeSleeve = true` parameter to `buildHand()` so runtime viewmodel hands omit rigid wrist stubs while existing near-plane/winding tests keep default behavior unchanged.
  - Added `buildArmSegment(length, radiusStart, radiusEnd, withCuff)` for tapered navy tactical sleeves along local `+Y` with ribbed wrist cuffs, plus `WRIST_ANCHOR_LEFT` / `WRIST_ANCHOR_RIGHT`.
  - Added `SUPPORT_SLAP_HAND` (open palm-heel strike) and `SUPPORT_RACK_HAND` (index/middle hook for charging handle) with identical vertex topology to `SUPPORT_HAND` and `SUPPORT_MAG_HAND`.
- **`src/engine/systems/weapon/create.ts`**:
  - Replaced 2-pose `setSupportHandMorph` with zero-allocation 4-pose `setSupportHandPose(wMag, wSlap, wRack)` driven by `plan.handPose`.
  - Attached camera-space `armsRoot` (`leftArm`, `rightArm`) solved every frame (including `debug.freeze` showcase frames and `resetWeapon()`), and automatically hidden when `weapon.root` is reparented to world space during `?show=weapon` inspection.

## 4. Problems and Fixes

- **World-space showcase inspection (`src/engine/systems/weapon/showcase.ts`)**: `?show=weapon&wpose=side` moves `weapon.root` from `ctx.camera` to `ctx.scene` to inspect the gun in world space. Keeping `armsRoot` unconditionally visible on `ctx.camera` would have left disembodied sleeves floating in front of the showcase camera. Fixed in `create.ts` by gating `armsRoot.visible = root.visible && root.parent === ctx.camera` inside both `setVisible()` and `updateArmIk()`, and calling `updateArmIk()` even when `debug.freeze` is true so frozen reload showcase shots still render properly solved arms.
- **Near-plane & 240 Hz continuity invariants**: `spike-diag.test.ts` enforces `VIEW_NEAR = 0.01 m` clearance for rifle and hands at idle/ADS, and `reload-anim.test.ts` enforces max 240 Hz hand step delta `< 0.02 m` (`4.8 m/s`) and exact `rig.grip.p` pass-through at `cues.magin`. Keeping `TR4_RIG_SPEC.idle.p = [0.124, -0.128, -0.305]` and bounding `snappy` exponent to `2.6` satisfied all existing invariants on the first run.
- **Formatting**: `oxfmt --check` flagged minor formatting differences in `arm-ik.ts`, `reload-anim.ts`, `docs/aaa-gap-analysis.md`, and `docs/viewmodel-and-animation-plan.md`; formatted cleanly before committing.

## 5. Verification

- `pnpm typecheck` (`tsc --noEmit`): **PASS** (0 errors, `exactOptionalPropertyTypes: true`).
- `pnpm test` (Vitest): **82 / 82 test files passed** (`arm-ik.test.ts` 3 tests, expanded `hand-model.test.ts` 2 tests verifying identical vertex topology across all 4 support poses with and without sleeves + `buildArmSegment`, expanded `reload-anim.test.ts` 18 tests verifying easing profiles, rifle counter-motion, 4-pose `handPose` blending, and ordered `camCues`, plus `spike-diag.test.ts` 5 tests and `guards.test.ts` 39 tests).
- `pnpm build` (`tsc --noEmit && vite build`): **PASS** (6.05 s, 501 modules transformed).
- `pnpm fmt:check`: **PASS** (0 issues).
- Not verified in this headless VM: interactive live browser WebGPU visual playback (`pnpm test:e2e` requires GPU browser context; no WGSL shaders were modified).

## 6. Leftovers

- **Stage 3 (Multi-weapon roster & skinned arms)** remains planned in `docs/viewmodel-and-animation-plan.md`:
  - Replace segmented IK arm tubes with a single GPU-skinned `SkinnedMesh` driven by `arm-ik.ts`;
  - Introduce `WeaponDef` registry (`rifle`, `smg`, `shotgun`, `sidearm`) with holster/draw transitions;
  - Implement staged reload canceling (`MagOut → MagIn → Chambered`).
- Recommend interactive playtest pass on `cordon.chaxus.com` / local WebGPU browser to fine-tune directional camera impulse amplitudes and left-arm shoulder/pole coordinates to personal taste.
