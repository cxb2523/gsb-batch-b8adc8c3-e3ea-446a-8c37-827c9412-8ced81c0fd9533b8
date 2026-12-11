# Material textures follow the chosen quality

## Context

Found while measuring texture memory for `2026-11-29-hero-textures.md`: material textures are baked once at boot from
the boot quality preset (auto-detected unless `?q=`). The HUD applies the player's saved quality only after that, and
the menu's quality buttons and the renderer's automatic drop (ultra → high → medium → low on slow frames) change MSAA,
scale and effects but never the textures. A player who saved "low" got the auto-detected preset's textures (150 MB
instead of 37 MB); a player auto-dropped from high kept 355 MB of hero bakes.

## Thinking and evaluation

- Boot: the saved setting is in localStorage before anything bakes, so boot can resolve the preset from it. This also
  avoids baking twice on every load.
- Mid-game changes: reloading the page would lose the run; rebaking in place is possible because every cached material
  records its bake set (`userData.set`) and the renderer resolves textures from `material.map` each frame. Only the sets
  whose size actually changes are rebaked (between medium and high only the five hero sets).
- Freeing: baked GPU textures are registered with the texture store but not owned by it, so the renderer now keeps the
  GPUTexture per shim texture and destroys it on release.

## Approach

- `systems/hud`: `savedQualityName()` reads the saved preset ('' for auto); `boot.ts` resolves quality from `?q`,
  `?shot`, then the saved preset.
- `render/index.ts`: `releaseBake(textures)` drops and destroys baked GPU textures; `setQuality` calls
  `mats.setTexSize(quality.tex)`.
- `materials/index.ts`: `setTexSize(size)` rebakes the sets whose size changes, swaps the maps on the materials that use
  them, releases the old textures and keeps `stats()` accurate. A `tex` URL param still pins the size.

## Problems and fixes

- Console showed `bakedGpu is not defined` during testing: logs buffered from the hot-reload window between two edits of
  `render/index.ts`; a marker logged after a fresh load showed no new errors and every material had its texture.
- An early mid-game check read 150 MB after switching to high: the hidden browser pane runs slowly, so the automatic
  drop took the game back to medium within seconds (the rebake followed it, as intended).

- Review: the automatic drop runs inside a frame whose render list was already extracted, so releasing the old
  textures at once drew that frame untextured. Releases are now queued and freed at the start of the next frame.

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- Browser, `mats.stats()` material textures: saved "low" at boot 150 → 37 MB; mid-game high → medium → low → high:
  355 → 150 → 37 → 355 MB, no console errors, scene renders with the swapped textures.

## Leftovers

- `world/ground-setup.ts` picks its detail texture size from `quality.tex` at level setup only.
- A mid-game switch rebakes synchronously (on high → medium, the five hero sets); the hitch was not measured. Spreading
  it over frames like `prewarm` would soften the automatic drop.
