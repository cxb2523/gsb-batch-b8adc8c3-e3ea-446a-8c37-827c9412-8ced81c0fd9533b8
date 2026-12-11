# Architecture (current)

Goal: stay maintainable and easy for agents to pick up. Paths relative to `src/engine/`.

## Modules and dependency direction

| Directory                                            | Role                                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `gpu/`                                               | WebGPU renderer, WGSL, baking, post. Reads only `RenderList`; never imports game code                      |
| `math/` + `three/`                                   | Scene graph and math shim matching three r180; `three` alias points here (oracle tests use `three-oracle`) |
| `core/`                                              | Events, RNG, quality tiers, `run-variations`, and other cross-layer data                                   |
| `render/`                                            | `createRender`: scene graph → `RenderList` → gpu; resource ids and packing                                 |
| `materials/` `physics/` `props/` `world/` `systems/` | Materials, physics, props, levels, gameplay                                                                |

Hard rules (see `AGENTS.md`):

- `gpu/` does not read scene objects; does not import `world` / `props` / `systems` (guard tests enforce)
- Custom materials set `material.userData.gpuSpec`, read by `render/extract.ts`
- `world/` and `props/` do not import `systems/` (guard tests enforce)
- No WebGL fallback; no runtime three dependency

## Structural debt already paid down

- Material selection by name / uniform sniffing → `gpuSpec` tags
- Post-processing dual GLSL + WGSL → WGSL only
- Dead WebGL stubs (`WebGLRenderer` / `PMREMGenerator` / `ShaderChunk`) removed; `WebGLRenderTarget` kept as reflection texture handle
- `GameContext.renderer` is structural type `CanvasRenderer`; `readDefined` in `core/prelude`
- `materials/` 2D utilities in `materials/stencil.ts`, no `render/showcase` dependency
- world ↔ systems cycle broken (`run-variations` in `core/`)
- `gpu/ → world/` and `props/ → systems/` reverse imports broken (`seabird-spec`, `geometry-merge` moved to `core/`); `systems/input` decoupled from `systems/audio`

## Large files still worth splitting

| Area                                      | Direction                                                   |
| ----------------------------------------- | ----------------------------------------------------------- |
| `props/` / `level-kit`                    | Split by object / region; names match objects not materials |
| `systems/game.ts`, `hud/`, `audio.ts`     | Thin slices by domain                                       |
| `GameContext` as optional service locator | Required vs late-bound modules, fewer `readDefined`         |
| Debug `window.__*`                        | Move to `debug.ts`, DEV-only mount                          |

## Testing

- Strong: shim oracle; gameplay intent / feel / level / bindings; layer guards; partial e2e (including `?shadercheck=1`)
- Weak: deterministic snapshots of giant builders, screenshot goldens, AI regression still on eval-bench scripts

Order: add safety nets (tests / screenshots) before structural splits. Details in `performance-roadmap.md`, `design-notes.md`.
