# Design notes

Conclusions worth keeping in the repo long term.

## Rendering and performance

- **WebGPU only**: visual quality from quality tiers and auto downshift; never permanently cut quality for FPS.
- **Measurement**: same conditions, alternate with baseline, median (see `performance-roadmap.md`). GPU hot-path changes need before/after numbers.
- **RenderList**: gpu consumes packed draw data only; scene conventions live in `render/extract.ts`.
- **Static shadow cache**, **RenderBundle**, **object storage buffer**, **discrete LOD for containers / barriers**: proven GPU savings; full-scene compute culling was tried and rejected (regression).
- **Early-Z**: opaque geometry bucketed near→far by real distance; helps high-overdraw views.

## Gameplay polarity

- Hold-to-complete interactions must not use `!flag` (inverts polarity). Seal / boarding / melee / interact share one convention; guarded by e2e `gameplay regressions` and unit tests.
- AI must stop firing after the run ends (boarding / end state cuts attack sources).

## Levels and enemies

- Start at freight yard (railyard), then office district and quay; copy and branding follow Cordon lore (guards require `LINESMAN ARMS · K-LINE`, forbid `LONGSHORE` / `PAC-9`).
- Enemies: spotter and lurcher in separate files; shared perception / quota base in `systems/enemies/`. Tune AI with `scripts/ai-eval.mjs` seed-paired comparisons.

## Content direction

- Replay on one map: pressure tiers, weather, challenges, grades—before blind map expansion.
- Browser constraints: procedural generation, first-load and GPU budget first; see `content-gap-and-roadmap.md`, `map-expansion-plan.md`.

## Repository boundaries

- This repo is the standalone Cordon game (MIT).
- UI deps only from [chaxus/ran](https://github.com/chaxus/ran): ranui / ranuts / `@alixex/ranview`.
- Pages project and domain: `cordon` / `cordon.chaxus.com`.
