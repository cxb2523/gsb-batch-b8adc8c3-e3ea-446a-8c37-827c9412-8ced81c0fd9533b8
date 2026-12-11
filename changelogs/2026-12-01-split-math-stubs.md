# 2026-12-01 — Split `src/engine/math/stubs.ts` into domain submodules

## Context

`src/engine/math/stubs.ts` had grown to 2,691 lines (the largest file in the repository), bundling scene-graph nodes, buffer geometries, materials, renderables, cameras/lights, textures/render targets, bounding primitives, and audio/fog stubs into one file. It also held the last two non-test `as any` casts in `src/` (`WebGLRenderTarget.scissor` / `viewport`).

## Thinking and evaluation

| Option                                                                      | Verdict  | Why                                                                                  |
| --------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| Split into domain modules and rewrite all callers                           | Rejected | Unnecessary churn across dozens of files; higher merge conflict risk                 |
| Split into 9 focused domain modules + keep `stubs.ts` as a barrel re-export | Chosen   | Zero caller churn, strict acyclic runtime import graph, each file ~30–600 lines      |
| Keep `scissor`/`viewport` as `{ x, y, z, w } as any`                        | Rejected | `new Vector4(0, 0, 0, 0)` matches Three.js and eliminates the last non-test `as any` |

## Approach

Split `src/engine/math/stubs.ts` (2,691 lines → 15-line barrel) into:

- `src/engine/math/stub-types.ts` — shared type aliases
- `src/engine/math/scene-graph.ts` — `EventDispatcher`, `Layers`, `Object3D`, `Group`, `Scene`
- `src/engine/math/bounding.ts` — `Ray`, `Box2`, `Box3`, `Sphere`, `Plane`, `Frustum`
- `src/engine/math/buffer-geometry.ts` — `BufferAttribute` family, `BufferGeometry`, `InstancedBufferGeometry`
- `src/engine/math/textures.ts` — `Texture`, `CanvasTexture`, `DataTexture`, `DepthTexture`, `Source`, `WebGLRenderTarget` (`Vector4` `scissor`/`viewport`)
- `src/engine/math/materials.ts` — `Material` family + `Uniform`
- `src/engine/math/renderables.ts` — `Mesh`, `InstancedMesh`, `SkinnedMesh`, `Line`, `Points`, `Sprite`, `Bone`, `Skeleton`
- `src/engine/math/cameras-lights.ts` — `PerspectiveCamera`, `OrthographicCamera`, `StereoCamera`, `LightShadow`, `Light`, `PointLight`
- `src/engine/math/misc-stubs.ts` — `Timer`, `AudioContext`, `AudioListener`, `Audio`, `Fog`, blend/bind marker classes

## Problems and fixes

- Verified all cross-references from `bounding.ts` to `Object3D`, `BufferGeometry`, `BufferAttribute`, and `Sprite` are `import type` only, keeping the runtime module graph strictly acyclic.

## Verification

- `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check`, `pnpm build` (zero circular chunk warnings), and `pnpm test` (95/95 files, 557/557 tests) all passed locally.

## Leftovers

- Next candidates for modular splits: `src/engine/systems/weapon/create.ts` (2,419 lines), `src/engine/systems/audio.ts` (2,349 lines), `src/engine/systems/hud/index.ts` (2,274 lines), `src/engine/systems/game.ts` (2,158 lines).
