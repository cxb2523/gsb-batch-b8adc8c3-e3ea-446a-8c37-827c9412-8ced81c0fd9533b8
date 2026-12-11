# Wave 3: Compute Froxel Volumetric Fog, Parallel Startup Prewarm & Zero-Copy RenderList Worker Codec

## 1. Context

Starting from Wave 2 (`perf/wave2-audio-and-rain-occlusion`, PR #58), Cordon's volumetric fog still used a half-resolution 2D screen-space raymarcher (`vol.wgsl`) followed by two bilateral blur passes (`volBlurH` / `volBlurV`), which had three limitations:

1. **Cost & pass count**: 3 full-screen half-res render passes per frame with up to 40 raymarch steps per half-res pixel.
2. **Sun-only scattering**: dynamic local point lights (sodium yard lamps, extraction beacons, muzzle flashes, explosions) did not cast volumetric halos or light shafts in the harbour rain/mist.
3. **Depth-edge haloing & temporal shimmer**: 2D bilateral blur around thin geometry (crane trusses, fences, railings) could bleed or shimmer during rapid camera motion.

In addition, two remaining startup pipelines (`sky.ts` MSAA variants and `renderer.ts` `depthResolvePipeline`) still compiled synchronously on the main thread, and the `RenderList` boundary lacked a tested zero-copy `Transferable` codec for moving WebGPU rendering onto an `OffscreenCanvas` Worker.

## 2. Thinking and evaluation

| Option                                                                                                                                                                                                        | Status       | Rationale                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compute Froxel Volumetric Fog (`160×90×64` `rgba16float` 3D volume, 2 compute passes: `cs_inject` + `cs_scatter`, temporal reprojection, up to 16 dynamic point lights, trilinear lookup in `composite.wgsl`) | **Chosen**   | Eliminates 3 half-res render passes (`vol`, `volBlurH`, `volBlurV`), adds true 3D volumetric halos around sodium yard lamps / beacons / muzzle flashes, and stabilizes sub-slice jitter via temporal reprojection (`0.85` blend). Keeps `?froxel=0` fallback to legacy `vol` + blur for paired A/B benchmarking. |
| Keep 2D raymarcher and add a point-light loop inside `vol.wgsl`                                                                                                                                               | **Rejected** | Multiplying 16 lights × 24–40 steps × half-res pixels explodes fragment ALU cost and still suffers from 2D depth-edge haloing.                                                                                                                                                                                   |
| Parallel async prewarm (`Promise.all`) for `post.prewarm()`, `froxel.prewarm()`, `sky.prewarm()` (1×/4× MSAA), and `depthResolvePipeline`                                                                     | **Chosen**   | Uses `createRenderPipelineAsync` / `createComputePipelineAsync` concurrently during renderer boot, eliminating first-frame and MSAA-toggle pipeline compilation stalls.                                                                                                                                          |
| Zero-copy `RenderList` Worker codec (`packRenderList` / `unpackRenderList` in `render-list-transfer.ts`)                                                                                                      | **Chosen**   | Packs world matrices, point lights, custom shader spec keys (resolved from `CUSTOM_SPECS`), skin bone matrices, and instance buffers into flat `Float32Array`s + `Transferable[]` without breaking synchronous `GpuRenderer` / `window.__G` / E2E hooks.                                                         |
| Immediate full `OffscreenCanvas` Worker rewrite replacing `GpuRenderer`                                                                                                                                       | **Deferred** | `renderWorld` planar reflections, `baker` procedural material baking, and Playwright hooks currently interact synchronously with `GpuRenderer`; landing the verified zero-copy `RenderList` codec first de-risks the Worker migration without regressions.                                                       |

## 3. Approach

### Wave 3A — Complete Parallel Startup Pipeline Prewarm

- `src/engine/gpu/sky.ts`: Added `prewarm(): Promise<void>` compiling 1× and 4× MSAA sky dome pipelines concurrently via `device.createRenderPipelineAsync` (with sync fallback).
- `src/engine/gpu/renderer.ts`: Switched `depthResolvePipeline` creation to `device.createRenderPipelineAsync` and awaited `Promise.all([depthResolvePromise, post.prewarm(), sky.prewarm()])` at startup.

### Wave 3B — Compute Froxel Volumetric Fog (`160×90×64` 3D Volume)

- `src/engine/gpu/wgsl/post/froxel-inject.wgsl` (new): `@compute @workgroup_size(8, 8, 1)` shader over `160×90×64` exponentially distributed depth slices (`0.5 m` → `170 m`). Evaluates height-stratified mist, animated harbour wisps, interior dust boxes, far-cascade CSM sun shadows with dual-lobe Henyey-Greenstein phase, up to 16 dynamic point lights from `RenderList.lights`, and temporal reprojection via `prevViewProj`.
- `src/engine/gpu/wgsl/post/froxel-scatter.wgsl` (new): `@compute @workgroup_size(8, 8, 1)` front-to-back slice integration using Frostbite's energy-conserving analytical Beer-Lambert step, writing `(inScatter.rgb, transmittance)` into `rgba16float` 3D storage texture `tScatter`.
- `src/engine/gpu/froxel.ts` (new): Manages ping-pong `froxel-light-a/b` + `froxel-scatter` 3D textures, `packFroxelUniforms()` (960-byte 16-byte-aligned uniform packing + nearest-16 point light selection), async compute pipeline prewarm, and GPU timer pass scopes (`froxelInject`, `froxelScatter`).
- `src/engine/gpu/froxel.test.ts` (new): Unit tests verifying shader assembly (`horizonColorP`, `cs_inject`, `cs_scatter`), uniform packing, exponential `invLogRatio`, and distance-sorted 16-light capping.
- `src/engine/gpu/shader-sources.ts`: Registered `froxel-inject` and `froxel-scatter` in `allShaderSources()` so `?shadercheck=1` compiles both compute shaders at startup.
- `src/engine/gpu/post-shaders.ts`: Added `'float3d'` (`texture_3d<f32>`) texture kind and bound `tFroxel` + `SKY_HORIZON_WGSL` to `POST_PASSES.composite`.
- `src/engine/gpu/wgsl/post/composite.wgsl`: When `u.opt.w > 0.5`, performs a single hardware-trilinear 3D lookup into `tFroxel` plus analytic far haze beyond `170 m`; when `u.opt.w < 0.5` (`?froxel=0`), falls back to the legacy bilateral-upsampled `tVol`.
- `src/engine/gpu/post.ts`, `src/engine/gpu/renderer.ts`: Wired `froxel` lifecycle (`prewarm`, `resetHistory` on resize, `encode`, `dispose`), passed `input.list.lights` from `renderer.ts` into `post.encode()`, and skipped legacy `vol` + `volBlurH` + `volBlurV` passes when froxel volumetrics are active.

### Wave 3C — Zero-Copy `RenderList` Worker Transfer Codec

- `src/engine/gpu/render-list-transfer.ts` (new): `packRenderList()` and `unpackRenderList()` packing all draw matrices, point lights, skin matrices, instance buffers, and `CustomSpec` keys into contiguous `Float32Array`s with a deduplicated `Transferable[]` buffer list.
- `src/engine/gpu/render-list-transfer.test.ts` (new): Round-trip parity test covering static, instanced, skinned, custom-shader, LOD, and point-light draws.

## 4. Problems and fixes

- **`writeUniforms` return type in `src/engine/gpu/post.ts`**: `writeUniforms` originally returned `: boolean` (`cameraMoved`), while froxel dispatch also needed `hadPrev`, `prevVpCopy` (captured prior to overwriting `prevVpBuf`), `tx`/`ty`, `boxes`, and `sunK`/`ambK`. Removed the explicit `: boolean` return annotation so TypeScript infers the structured return object cleanly without duplicating matrix math.
- **Coordinate convention alignment between compute froxels and post-processing**: `post/helpers.wgsl` uses GL bottom-left `vUv` while WebGPU textures have top-left `y = 0`. Matched both `froxel-inject.wgsl` (`vUv = vec2f(texUv.x, 1.0 - texUv.y)`, `prevTexUv.y = 0.5 - prevNdc.y * 0.5`) and `composite.wgsl` (`tuv(vUv)`) so 3D lookups and temporal reprojection align pixel-for-pixel.

## 5. Verification

Ran on branch `perf/wave3-froxel-and-async-pipelines`:

- `pnpm exec oxfmt ...`: PASS
- `pnpm typecheck`: PASS
- `pnpm lint`: PASS
- `pnpm test`: **101 / 101 test files, 569 / 569 tests PASS** (including `froxel.test.ts`, `render-list-transfer.test.ts`, and `wgsl-smoothstep.test.ts`)
- `pnpm build`: PASS

**Not verified in this VM**: live WebGPU browser rendering (`pnpm test:e2e` / `?shadercheck=1` / GPU `pnpm bench` comparing `?froxel=1` vs `?froxel=0`) cannot run inside this headless cloud VM due to SwiftShader's Dawn watchdog; CI runs full Chromium `?shadercheck=1` and E2E on PR push.

## 6. Leftovers

- Run paired `?froxel=1` vs `?froxel=0` `pnpm bench` on a hardware WebGPU machine (e.g., Apple Silicon or discrete desktop GPU) to record exact GPU frame-time deltas.
- Wire `packRenderList` / `unpackRenderList` into an opt-in `?worker=1` `OffscreenCanvas` Web Worker renderer once `renderWorld` / `baker` have async message proxies.
