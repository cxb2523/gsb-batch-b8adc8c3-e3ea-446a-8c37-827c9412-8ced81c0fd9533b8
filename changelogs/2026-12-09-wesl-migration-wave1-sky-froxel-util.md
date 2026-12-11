# 2026-12-09 — WESL Migration Wave 1: Sky, Froxel, Mip & Depth Resolve

## 1. Context

With `wesl-plugin/vite` and `ranlexer/wgsl` (`0.1.0`) landed in PR #62 and PR #64, `froxel-inject.wesl` was the first WESL shader in Cordon. Wave 1 migrates the next cleanest shader families (`sky/`, `froxel-scatter`, `util/mip`, `util/depth-resolve`) from `?raw` string concatenation to build-time `.wesl?static` modules and expands `ranlexer/wgsl` reflection assertions.

## 2. Thinking and Evaluation

| Option                                                                        | Decision   | Reason                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrate all 87 shaders in one mega-PR                                         | Rejected   | Large diff, high review/regression risk across bake/post/scene                                                                                                                                                   |
| Wave 1: migrate `sky/` + `froxel-scatter` + `util/mip` + `util/depth-resolve` | **Chosen** | Eliminates manual concatenation in `sky-shaders.ts`, makes `froxel.ts` & `textures.ts` 100% WESL, and validates WESL multi-file imports (`uniforms` + `horizon` + `noise2` + `common` → `dome`/`env`) end to end |

## 3. Approach

- **Sky (`src/engine/gpu/wgsl/sky/`)**:
  - Renamed `common-uniforms.wgsl` → `uniforms.wgsl` (valid WESL module identifier without hyphen).
  - Parameterized `noise2.wgsl` with `n2Tex` / `fbm3Tex` / `fbm5Tex` (keeping thin `n2`/`fbm3`/`fbm5` wrappers for legacy `?raw` `post/dirt.wgsl`, automatically stripped by WESL DCE for sky shaders).
  - Converted `common.wesl`, `dome.wesl`, `env.wesl`, and `prefilter.wesl` to WESL; removed manual `SKY_COMMON + ...` string concatenation in `src/engine/gpu/sky-shaders.ts`.
  - Updated `src/engine/guards.test.ts` and `src/engine/gpu/sky.ts` comment references.
- **Standalone & bake blit shaders**:
  - Converted `post/froxel-scatter.wesl`, `util/mip.wesl`, `util/depth-resolve.wesl`, `bake/normal.wesl`, and `bake/copy.wesl` (`bake/blit_header.wgsl` + `bakeVertex` helper in `bake/vs.wgsl`) to `?static` imports.
- **Engine-wide reflection contracts (`src/engine/gpu/wgsl-validate.test.ts`)**:
  - Locked all major CPU/GPU uniform and storage structs across the renderer: `FroxelU` (960 B), `Sky` (192 B), `Frame` (1024 B), `Obj` (256 B), `ShadowFrame` (64 B), Post `U` (704 B) & `P` (32 B), and `BlitUniforms` (16 B).

## 4. Problems and Fixes

- `sky/common-uniforms.wgsl` contained a hyphen, which is not a valid WESL path identifier segment; renamed to `sky/uniforms.wgsl`.
- `sky/common.wesl` previously declared `@vertex fn vs_main` directly; refactored to helper `fn skyVertex(i: u32) -> V` imported by root entry points `sky/dome.wesl` and `sky/env.wesl` so each root module explicitly owns its `@vertex` and `@fragment` entry points.

## 5. Verification

- `pnpm fmt && pnpm check`: `fmt:check`, `lint` (0 warning/error), `typecheck` (0 error), and full `vitest` suite (101 test files, 572 tests) all passed.
- `pnpm check:wgsl`: 5/5 tests passed in ~180 ms.
- `pnpm build`: clean production build.

## 6. Leftovers

- Wave 2: migrate `scene-shaders.ts` (6 files) and lock scene uniform struct byte layouts.
- Wave 3: migrate `post-shaders.ts` (22 files) with WESL `@if(USE_F16)` conditional compilation.
- Wave 4: migrate `bake-shaders.ts`, `custom-specs.ts`, and `water-specs.ts`.
