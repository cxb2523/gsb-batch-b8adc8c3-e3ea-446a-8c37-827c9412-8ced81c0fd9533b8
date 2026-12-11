# Cordon engine

Domain-split WebGPU FPS engine (no three.js at runtime: `three` resolves to the local shim in `math/` and `three/`). See [../../README.md](../../README.md) and the repo root README.

| Path                       | Factory                                                                             | Role                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `boot.ts`                  | `boot`                                                                              | Load order + rAF                                                                |
| `render/`                  | `createRender`                                                                      | Renderer, scene, camera (WebGPU, see `gpu/` and `render/WEBGPU.md`)             |
| `render/backend.ts`        | `probeGraphicsBackend`                                                              | WebGPU capability + migration blocker inventory                                 |
| `gpu/post.ts`              | `createPost`                                                                        | HDR / AgX stack (WGSL in `gpu/post-shaders.ts`)                                 |
| `materials/`               | `createMaterials`                                                                   | Procedural mats                                                                 |
| `physics/`                 | `createPhysics`                                                                     | Colliders                                                                       |
| `props/`                   | `createProps`                                                                       | Facade; `geom.ts` helpers                                                       |
| `props/builders.ts`        | registers prop kits                                                                 | Prop families in `portable/`, `structures/`, `machines/` on `kit.ts`            |
| `world/level.ts`           | `createLevel`                                                                       | Playable yard factory                                                           |
| `world/level-kit.ts`       | `levelBackdrop`                                                                     | Backdrop composition (cranes, ship, boat, skyline, birds, lamps)                |
| `world/harbour-skyline.ts` | `buildHarbourSkyline`                                                               | Harbour skyline: neighbour terminals, breakwater, anchorage, far shore          |
| `world/backdrop.ts`        | `createBackdrop`                                                                    | Backdrop entry                                                                  |
| `world/ground.ts`          | `createGround`                                                                      | Ground assembly (`world/ground-setup.ts`: apron, sea, rain, mirrors)            |
| `systems/*`                | `createFx` … `createGame`                                                           | Gameplay                                                                        |
| `systems/fx-synth/`        | `dsp` / `weapons` / `player-impacts` / `enemies-combat` / `ambience-music` / `bank` | Procedural audio DSP primitives and sample bank (re-exported via `fx-synth.ts`) |
| `systems/weapon/`          | `create` / `showcase` / `enemy-models`                                              | Player gun, showcase, enemy geometry builders                                   |
| `core/events.ts`           | `GameEvents`                                                                        | Canonical event name catalog                                                    |
| `three/binds.ts`           | —                                                                                   | Named three.js-compatible re-exports (the shim)                                 |

Module bags use readable names (`renderModule`, `propsModule`, `levelModule`, …)
and live on their domain module; `registry.ts` is the sole `assignModule` wiring site.
`boot.ts` also builds a `showcaseRegistry` map of those bags for showcase URLs.

HUD compass helpers live in `systems/hud/helpers.ts` (not `enemies`).
Prop math aliases live in `props/constants.ts` (`PROP_PI` / `PROP_HALF_PI`).

Sanity: `pnpm test` (domain bags + event bus shape + no skeleton kit + playability guards, `guards.test.ts`).

### Dark-area readability

Night wet-port look stays cinematic — no sun blast, no shadow kill. Soft fills:

- IBL `envIntensityOutdoors/Indoors` (no hemisphere light)
- Auto-exposure `minExposure` floor so bright sky doesn’t dunk shadows
- Softer AgX `lookPower` / AO / vignette + slight black lift in `gpu/post-shaders.ts` (tonemap pass)

### Quality-preserving performance

Visual quality is the product selling point — **do not** lower default `high` /
`ultra` knobs (`shadow`, `volSteps`, `planar`, `rain`, `tex`, motion blur). Prefer:

- **Planar reflection** (`world/mirror.ts`): skip when the plane is off screen or the camera is
  indoors; reuse the last texture while nearly still (`REUSE_FRAMES`); the sea's is smaller,
  redrawn every third frame and draws only what stands at or beyond the waterline.
- **Rain:** streak count scales with `quality.rain`; far streaks are dropped early
  in the vertex shader (`farDrop`); splashes reuse the streaks' seeds (`world/rain.ts`).
- **Boot audio:** keep rifle shots / outdoor tails / concrete steps on `boot: 1`;
  defer dry-fire + water/metal steps to the async synth queue.
- **Materials:** budgeted `mats.prewarm` after Ready (same bake resolution).
- **Bundles:** Vite `manualChunks` for chrome / `fx-synth` / level-kit /
  prop builders (parse cost, not draw quality).

### Graphics backend (WebGPU only)

Cordon’s **runtime graphics path is native WebGPU** (`src/engine/gpu/`).  
There is **no WebGL2 fallback**. Missing `navigator.gpu` fails boot.
The `three` package is removed; leftover imports resolve to `src/engine/three/shim.ts`.

**M0:** the WebGPU renderer draws the scene graph the game modules build
(`render/extract.ts` turns it into a `RenderList`, `gpu/scene-draw.ts` draws it); the shim matches three r180.
Visual-parity milestones M1–M5 are done: `render/WEBGPU.md`.

Format: `pnpm fmt` (oxfmt).

### Input polarity

Hold / polarity bugs sometimes wrote `!flag` for “while held”. That **inverts**
controls (idle auto-fires; LMB stops fire). Holds go through pure helpers:

- Weapon: `systems/weapon/intent.ts` (`wantFire` / `wantAds` / `wantSprintPose` /
  `shouldResetIdleInspect`)
- Player: `systems/player-intent.ts` (`canAttemptSprint` / `nextJumpBuffer`)
- Game: `systems/game-intent.ts` (`wantPause` / `wantResume` / `wantInteract`)

Covered by unit tests, source guards (`guards.test.ts`),
and a Playwright Deploy-no-autofire probe (`window.__stats().shots` / `.ammo`).

Cross-module side effects use `GameEvents` from `core/events.ts` (not raw
string literals). `context.ts` exposes typed `InputApi` / `PlayerApi` / `WeaponApi`
edges so call sites can shrink `EngineModule` casts over time.

Rules of thumb:

| Kind          | Pattern                                             | Example                         |
| ------------- | --------------------------------------------------- | ------------------------------- |
| Positive hold | use the flag                                        | `fire`, `ads`, `sprinting`      |
| Inhibit       | negate **inside** a named helper                    | `!fireHeld` in canAttemptSprint |
| Banned        | `!….fire` / `!….ads` / `!….sprinting` at call sites | causes auto-fire / auto-ADS     |

Viewmodel lighting: `viewCamera` is layer `qualityScale` only — directional lights that
should illuminate arms/gun must `layers.enable(qualityScale)`. Gloves must stay
dielectric (`glove_fabric.metal: 0`).
