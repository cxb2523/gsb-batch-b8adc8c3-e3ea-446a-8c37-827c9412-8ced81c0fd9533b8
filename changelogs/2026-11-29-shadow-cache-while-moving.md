# 2026-11-29 Keep the static shadow cache while the camera moves

## 1. Context

The static shadow caster cache (`staticShadowMap`, docs/performance-roadmap.md phase 2) only re-records the static
casters when the light matrix or the static caster set changes. A walking benchmark (`pnpm bench --walk`, new) showed
it re-recorded the near cascade on **every** frame (0.99–1.0 re-bakes/frame in all five scenes) and the far cascade
on every redraw frame: the documented saving only applied to a camera standing still. Two causes:

1. `renderer.ts` re-fitted both cascades to the camera every frame. The texel snap moves the fit in ~2 cm / ~6 cm
   steps, and the cache needs an exact matrix match.
2. `scene-draw.ts` `applyUpdates` cleared the whole cache on any resource upload. Some dynamic geometry uploads every
   frame (seen indoors in shedW / shedE: 1–3 geometries per frame), so the cache never survived a frame there.

## 2. Thinking and evaluation

- Cascades stay on an anchor until the camera drifts off it, measured in light space. The cascade is still snapped to
  whole texels in world space, so an anchored map samples the same world texel grid as a freshly fitted one; only the
  coverage edge moves.
  - Near: geometry within split × 1.15 (18.4 m) uses the near map only while inside its ±20 m extent minus the 2%
    edge (0.8 m). 0.7 m of drift (plus 0.035 m normal bias and ≤0.01 m snap) keeps every near-shadowed pixel on the
    near map; no texel density change. Past that a pixel would fall back to the far map, never lose its shadow.
  - Along the light axis the anchor re-fits after 30 m (depth range is ±149 m).
  - Far: 1.5 m moves the ±60 m map's faded outer edge by at most 2.5%.
  - Rejected: a larger near map with more margin (lower texel density = a quality cut).
- The cache key hashes the identity of each static caster's GPU geometry (`geometries.update()` makes a new object,
  LOD swaps change it) instead of a global epoch, so only uploads that touch a static caster re-bake it. Cutout
  casters already hash their material bind group, which changes with texture re-uploads.

## 3. Approach

- `gpu/renderer.ts`: `fitAnchored()`; the anchors reset when the sun direction changes. `__stats().shadowBakes`
  counts static re-bakes per cascade.
- `gpu/scene-draw.ts`: `idOf(p.geo)` in `computeStaticShadowSig`; the resource epoch is gone (it only served the
  shadow cache); uploads still invalidate the world RenderBundle as before.
- `scripts/bench.mjs`: `--walk` (4 m/s straight line during the 2 s window) and re-bakes per frame per cascade.

## 4. Problems and fixes

- First anchored build still re-baked every frame: the last sun direction was kept in a `Float32Array`, which never
  compares equal to the float64 `lighting.sunDir`, so the anchors reset each frame. Kept as plain numbers.
- After that, indoor scenes still missed on every frame: traced with temporary logging to the upload-wide
  invalidation (cause 2).

## 5. Verification

Production builds, Apple Silicon Mac, headless Chrome, DPR 1, vsync (60), `?dynres=0`, `--walk`, 3 alternating rounds,
median [min–max]. Baseline = the same code with zero drift allowance and the upload-wide invalidation.

| scene  | near re-bakes/frame | far re-bakes/frame | commands    | GPU p50 ms                       |
| ------ | ------------------- | ------------------ | ----------- | -------------------------------- |
| yard   | 0.99 → 0.08         | 0.50 → 0.05        | 1469 → 1690 | 8.6 [7.1–10.0] → 7.3 [7.2–9.4]   |
| shedW  | 1.0 → 0.02          | 0.50 → 0.01        | 1197 → 331  | 7.2 [6.6–8.1] → 7.8 [7.8–9.6]    |
| shedE  | 1.0 → 0.03          | 0.50 → 0.02        | 1485 → 1094 | 7.5 [7.0–9.2] → 7.9 [7.2–9.2]    |
| quay   | 0.99 → 0.07         | 0.50 → 0.05        | 3183 → 2629 | 7.5 [6.6–7.8] → 7.2 [6.5–7.3]    |
| stacks | 1.0 → 0.08          | 0.50 → 0.07        | 2039 → 1716 | 9.6 [9.5–10.8] → 10.0 [7.9–10.0] |

- Re-bakes and (mostly) commands drop clearly. GPU p50 changes are inside the round-to-round spread: on this Apple
  GPU the static shadow pass overlaps other passes, so no GPU-time win is claimed. Expected to matter more on GPUs
  that do not overlap passes (not measured).
- `pnpm test` (including a new `scene-draw.test.ts` case: an unrelated upload keeps the cache, the caster's own
  re-upload invalidates it; fails without the fix), `pnpm typecheck`, `pnpm lint`.
- Not verified: a pixel diff of shadows anchored vs re-fitted (the scenes are night and rain-heavy); the equivalence
  rests on the texel-grid argument above.

## 6. Leftovers

- Uploads still invalidate the world RenderBundle every frame indoors; `bundleMatches` already compares buffers, so
  that invalidation may be removable too (not measured).
