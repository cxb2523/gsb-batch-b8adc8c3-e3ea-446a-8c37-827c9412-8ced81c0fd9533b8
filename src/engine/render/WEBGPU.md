# WebGPU renderer (Cordon)

**Production runtime: WebGPU only.**  
There is **no WebGL2 fallback**. `createRender` uses `src/engine/gpu/` (native WGSL).  
The `three` package is not a runtime dependency; leftover imports resolve to `src/engine/three/shim.ts`.

Capability inventory: `render/backend.ts` → `WEBGPU_BLOCKER_INVENTORY`.

## How to run

```bash
pnpm install
pnpm fmt
pnpm check
pnpm dev   # WebGPU browser required
```

Shader changes: run `pnpm check:wgsl` for sub-second static WGSL validation (`wgslender.validate()` + `smoothstep` edge guard across every assembled f32/f16 shader), then `pnpm test:e2e` (`?shadercheck=1` compiles every shader in Chromium). New modular shaders can use `.wesl?static` (`wesl.toml`) for build-time linking and DCE; all assembled shaders are listed in `gpu/shader-sources.ts`.

## Architecture

- Per-frame input is plain data: `frame(dt, { list, main, viewmodel })` (`gpu/render-list.ts`).
- `render/index.ts` owns the scene container and cameras. Each frame `render/extract.ts` builds a `RenderList`: draw data with resolved surfaces, skin / instance arrays, packed custom uniforms, point lights; cameras as matrices (`CameraData`).
- Geometries, textures and identities are numeric resource ids from `render/resources.ts` (`GeometryData`, `TextureData`); `gpu.updateResources` consumes `ResourceUpdates` before each frame.
- Custom WGSL is selected by `material.userData.gpuSpec` (specs in `gpu/custom-specs.ts` / `water-specs.ts`; telegraph cone is `'telegraph'`).

## What's implemented

- Full scene graph draw: level, backdrop, ground, props, enemy GPU skinning, instanced meshes, rifle viewmodel (own pass).
- three r180 `MeshStandardMaterial` lighting (GGX), sun with 2-cascade CSM, point lights, unlit `MeshBasicMaterial`, WGSL telegraph cones. Shim math matches three r180 (`math/*.parity.test.ts`).
- Post (`gpu/post.ts`, `gpu/post-shaders.ts`): half-res depth, SSAO + depth-aware blur, volumetric light, composite, motion blur, 6-level dual-filter bloom, streak, metering + sun occlusion, grade (ACES/AgX, flare, dirt, vignette, damage), FXAA + sharpen + grain. The 1×1 `adapt` ping-pong (`wgsl/post/adapt.wgsl`) meters the scene key, sun visibility and a log2 luminance spread with frame-rate-independent asymmetric smoothing (`pu.a = rates + dt`; brightening closes faster than darkening), so camera motion, rain and crossings between indoor/outdoor areas cannot produce a one-frame brightness jump.
- Textures (`gpu/textures.ts`): canvas / image / DataTexture uploads with three conventions (`srgb` → `rgba8unorm-srgb`, `flipY`, mips, wrap, UV matrix); `map` / `normalMap` / `roughnessMap` / `metalnessMap` / `aoMap`; decals via pipeline depth bias.
- Procedural materials (`gpu/baker.ts`, `gpu/bake-shaders.ts`): 27 bake surfaces. `materials/index.ts` bakes only through `render.bakeSurface`.
- Surface patch in `fs_pbr` (`materials/decals.ts` / `applyDecalPatch`): triplanar, wetness / grime / streaks (`SL_FX`), tint modes, dithered cutouts.
- Sky (`gpu/sky.ts`, `gpu/sky-shaders.ts`): dome drawn after opaque geometry and before transparents with `depthCompare: 'less-equal'` (Early-Z) and horizon cloud short-circuit; thunder via `GameEvents.Thunder`. Environment cube from `uEnv = 1` capture + GGX prefilter (6 levels); IBL at `envIntensityOutdoors` 2.4; viewmodel × `viewFill` 1.35.
- Shadows: PCSS per cascade with hardware 2×2 bilinear `textureSampleCompareLevel` (12-tap near / 8-tap far Vogel filter, receiver-plane bias); normal bias 0.035 m; cutout in the shadow pass for `alphaTest` + `map` meshes; static shadow cache skips redundant 16 MB copy when no dynamic casters are visible.
- Interior probe from `level.interiorBoxes[0]` for `userData.interior` materials (`envIntensityIndoors` 1.25) and the viewmodel indoors; all interior boxes (up to 4) are forwarded to camera indoor check, volumetric mist, and wet-SSR masking.
- Custom materials (`gpu/custom.ts`, specs + water): lamps, seabirds, rain streaks / drips / splashes, sea, apron, particle smoke / glow, plus standard-material particle shells / debris / holes.
- Planar reflection (`world/mirror.ts`): up to two slots (apron + sea); oblique near plane; sea at 40 % size every third frame; uses lightweight `collectVisibleOwners()` instead of full scene extraction; skips duplicate full-res ground SSR in `composite` when enabled.
- Viewmodel: red-dot optic + muzzle flash as custom specs; `rifleDetail` inside `fs_pbr` behind `FLAG_RIFLE`.
- Resolution & quality: internal size capped at 2.3M pixels with dynamic resolution (`gpu/dyn-res.ts`, floor 0.6, `?dynres=0` off). Quality presets wire `msaa`, `volSteps`, `motionBlur`, `bloom`, and `planar` directly to `gpu/`. Auto quality drop ultra → high → medium → low when stuck at the floor.
- Local exposure: separable 9+9 bilateral blur (`localLumH` + `localLum`, `r16float`) builds the 1/8-res log base; `grade.wgsl` splits post-exposure luminance into compressed base + untouched detail (`pu.a.w = 1`). Highlight/shadow factors are environment-adaptive: `adapt.wgsl` writes the smoothed stop spread into `ad.b`; `leStrengths()` maps it (mirrored by `gpu/tone-control.ts` `mapSpreadToStrengths`, parity-tested) from weak flat-scene compression (0.88/0.96) through the shipped reference (0.75/0.90 at 4.5 stops) to strong wide-range compression (≈0.60/0.82 at 8 stops). The curve depends only on per-frame scene data — never on quality tier, scale or MSAA — so tier switches and resizes stay coherent. `?skip=localLum` disables the LE branch. `__G.render.gpu.postTone()` / `__stats().tone` expose the constants and post texture/buffer lifetime counters (create/destroy balance for the no-growth stress checks). AO targets use `rg8unorm`; shadows, reflections, world, viewmodel, and post submit in a single `queue.submit()` per frame.
- GPU timing (`gpu/gpu-timer.ts`) with `timestamp-query`; `__stats().gpuMs.span` is the reliable frame GPU time on Apple GPUs.
- MSAA 4× on `high` / `ultra` (2× on `medium`, off on `low`) for world + viewmodel; planar reflection stays single-sampled and skips indoors.
