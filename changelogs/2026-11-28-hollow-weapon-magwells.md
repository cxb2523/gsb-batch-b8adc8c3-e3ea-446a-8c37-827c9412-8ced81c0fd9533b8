# 2026-11-28 — Hollow Weapon Magazine Wells & Loading Port Geometry Fix

## 1. Context

During first-person reload animations, the weapon rolls so the camera looks directly into the magazine well / shell loading port. On inspection, the openings were visibly plugged shut by solid lower-receiver blocks:

- **TR-4 Linesman (`rifle-model.ts`)**: `lowerReceiver()` extruded a single solid slab across the entire lower receiver (`x ∈ [-0.0166, +0.0166]`), built the flared magwell lip with front-to-back `section()` extrusion (creating a solid horizontal bottom cap at `y = -0.056`), placed a flat dark plate inside the solid metal, and ran a front pivot through-pin right across the middle of the well (`u = 0.088`).
- **VX-9 Kestrel (`smg-model.ts`)**: The polymer lower receiver and magwell funnel were solid boxes plugging the opening.
- **P12 Sidearm (`pistol-model.ts`)**: The pistol grip and flared magwell rim were solid boxes, and both the grip and magazine used `+0.26` instead of `PISTOL.magRake` (`-0.26`), tilting opposite to the magazine reload axis.
- **M87 Breacher (`shotgun-model.ts`)**: The steel receiver was a single solid slab with a dark loading-port sticker protruding below its bottom face.

## 2. Thinking and Evaluation

A flat dark decal stuck on a solid bottom face still reads as plugged when viewed at an oblique reload roll angle. Instead, every weapon's magazine well or loading port should be genuinely hollow with 4 perimeter walls, a flared rim/bevel around the mouth, and recessed matte-dark interior shadow liners + ceiling deep inside so the cavity reads with real 3D depth under every lighting condition.

## 3. Approach

- **`src/engine/systems/weapon/rifle-model.ts`**:
  - Added a right-handed vertical extrusion helper `plan()` (`X, FWD, Y`).
  - Split `lowerReceiver()` into rear receiver, front magwell wall, and left/right magwell walls around an open cavity (`x ∈ [-0.0124, +0.0124]`, `u ∈ [0.0355, 0.0975]`).
  - Replaced the broken `section()` lip with a vertical `plan()` beveled flared magwell collar (`y ∈ [-0.056, -0.050]`).
  - Replaced the front pivot through-pin at `u = 0.088` with flush external pin caps on the left/right outer walls, and recessed dark cavity ceiling & inner liners `4.95 cm` deep (`y = -0.0065`).
- **`src/engine/systems/weapon/smg-model.ts`**:
  - Stopped the solid lower receiver behind the magwell (`z = -0.0435`) and replaced the solid funnel with a 4-wall hollow magwell, 4-piece flared bottom collar, and recessed dark cavity ceiling (`y = -0.013`) & inner wall liners.
- **`src/engine/systems/weapon/pistol-model.ts`**:
  - Replaced the solid grip & rim with a tilted 4-wall hollow grip chute + open flared magwell rim (`gripBox()` aligned to `PISTOL.magRake = -0.26`), recessed dark chute ceiling & liners, and fixed the magazine body/baseplate rotation to match `PISTOL.magRake`.
- **`src/engine/systems/weapon/shotgun-model.ts`**:
  - Split the lower steel receiver around an open `2.0 cm`-deep bottom shell-loading port (`x ∈ [-0.0115, +0.0115]`, `z ∈ [-0.088, -0.022]`), recessed the dark interior liner, and added an internal metallic shell-lifter carrier tongue.
- **`src/engine/systems/weapon/catalog.test.ts`**:
  - Added a double-sided Möller–Trumbore raycast regression test shooting rays up into every weapon's magwell/loading port across multiple offsets to verify unobstructed cavity depth and closed interior ceilings.

## 4. Problems and Fixes

- **P12 grip/magazine rake sign mismatch**: The new raycast test immediately caught that `rotateX(+0.26)` tilted the P12 grip forward instead of rearward along `PISTOL.magRake = -0.26`. Aligning both `gripBox()` and the P12 magazine to `PISTOL.magRake` fixed the chute geometry and reload trajectory alignment.

## 5. Verification

- `pnpm typecheck` (`tsc --noEmit`): **PASS**.
- `pnpm test` (Vitest): **87 / 87 test files passed (500 / 500 tests)**, including the new hollow-magwell raycast regression in `catalog.test.ts`, `spike-diag.test.ts`, and `reload-anim.test.ts`.
- `pnpm build` (`tsc --noEmit && vite build`): **PASS** (`516 modules transformed`, main chunk `731.20 kB` / `265.03 kB` gzip).
- Not verified in this headless VM: live in-browser visual inspection of reloads across all 4 weapons.

## 6. Leftovers

- Recommend visually inspecting tactical/empty reloads for TR-4, VX-9, M87, and P12 in-browser to confirm the recessed cavity depth and lighting contrast look crisp.
