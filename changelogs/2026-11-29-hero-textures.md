# Twice-size bakes for ground and walls on high

## Context

Last item of the visual-quality pass: "2048 bakes on high quality; rain puddles, ripples and reflections". Looking
first showed puddles were already in place (world/apron-field.ts, gpu/wgsl/water/apron.wgsl: pooling water level, rain
ripples, Fresnel and planar reflections), so only the bake resolution needed work.

Measured on the high preset: 29 bake sets, 150 MB of material textures; most sets are size 0.5 (512 px) and the
largest 1024. Only asphalt was a `hero` set, and it reached 2048 only on ultra.

## Thinking and evaluation

- Raising every bake to 2048 on high would be about 4× memory (~600 MB): too much for the preset auto-picked on any
  non-Intel desktop GPU.
- Texel density says where it pays: wall paint 2.5 m / 1024 ≈ 2.4 mm per texel, floor concrete ≈ 2.9 mm. At 1440p a
  pixel on the floor near the feet (~1.7 m) is ~1.8 mm, so those textures are magnified ~1.6× up close; beyond ~3 m
  1024 already suffices. So only the large surfaces the player walks up to: ground and walls.
- The doubling first keyed on `tex >= 1024`, which also caught medium (integrated GPUs). The high preset's `tex` is now
  2048 instead and doubling needs 2048; every non-hero bake stays capped at 1024, and `ground-setup.ts`'s `>= 1024`
  check is unchanged in effect.

## Approach

- `decals.ts`: concrete, paint, paint_wall and brick join asphalt as `hero`.
- `materials/index.ts` `resolveTexSize`: hero sets bake at twice their size (max 2048) when the requested size is 2048.
- `core/prelude.ts`: high preset `tex` 1024 → 2048.

## Problems and fixes

- Found while measuring: the HUD applies the saved quality setting after the materials are baked (and the renderer
  drops quality on low frame rate), so a saved "low" still renders with the boot preset's textures. Pre-existing, left
  as is (see Leftovers).

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- `mats.stats()` material textures: high 150 MB → 355 MB; ultra 198 MB → the same hero sizes as high (~355 MB);
  medium unchanged at 150 MB (checked with `?q=medium`).
- Same-view screenshots inside the office building, but the browser pane is 800 px wide, too small to show a texel
  difference; the gain is argued from texel density above, not seen. Bake time on boot was not measured.

## Leftovers

- Textures following quality changes: fixed in `2026-11-29-quality-texture-size.md`.
- `?show=weapon` inspect poses.
