# Performance roadmap: 120 FPS target

Cordon is a tech exploration project: **maximum visual quality, 120 FPS target**, latest browsers only (WebGPU, recent web platform APIs)—no compatibility fallbacks.
120 FPS means **8.3 ms** per frame (CPU and GPU each within 8.3 ms, parallel where possible); the display must support 120 Hz for rAF to reach 120.

## Current baseline

Measurement: dev Mac, headless Chrome, `--disable-gpu-vsync --disable-frame-rate-limit` (uncapped), four fixed cameras, 2 s rAF each, 3 rounds median, alternate with production. Units: fps.

DPR 1 (1280×720):

| Variant                    | Startup → Ready | yard | shedW | shedE | quay  |
| -------------------------- | --------------- | ---- | ----- | ----- | ----- |
| Ours, dynamic res, MSAA 4× | 2.6 s           | 74.1 | 77.4  | 79.8  | 108.8 |
| Ours, fixed res, MSAA 4×   | 2.4 s           | 54.8 | 67.3  | 67.0  | 84.5  |
| Ours, fixed res, no MSAA   | 2.7 s           | 78.2 | 98.2  | 79.5  | 112.7 |
| Production WebGL           | 3.2 s           | 62.4 | 76.2  | 61.7  | 101.2 |

DPR 2 (1440×900 viewport):

| Variant                    | Startup | yard | shedW | shedE | quay |
| -------------------------- | ------- | ---- | ----- | ----- | ---- |
| Ours, dynamic res, MSAA 4× | 2.4 s   | 34.2 | 48.3  | 57.2  | 44.8 |
| Ours, fixed res, MSAA 4×   | 2.3 s   | 31.9 | 62.3  | 40.3  | 58.3 |
| Production WebGL           | 3.1 s   | 37.3 | 50.9  | 45.0  | 72.5 |

Reading the numbers:

- Far from 120: DPR 1 best view ~110, yard ~55–78; DPR 2 we are ~32–62.
- **MSAA 4× is costly uncapped**: fixed res, MSAA off, yard / shedW / shedE / quay +43% / +46% / +19% / +33% (yard 54.8 → 78.2). Next AA step should be TAA / temporal upscale, not more MSAA.
- Uncapped data is noisy (DPR 2 “dynamic” slower than “fixed” in some views—noise plus dyn-res tuned for 60 fps, inferred); need per-pass GPU timing. Timestamp queries were unreliable on this Mac (~5 ms per pass, negatives); now using full-frame GPU span (phase 0).
- Capped-at-60 same conditions: DPR 1 matches or beats production; DPR 2 ahead except shedW (43.4 vs 44.7)—see docs/design-notes.md; uncapped DPR 2 quay etc. still behind production—next chase.

## Roadmap

### Prerequisite: render data interface (done)

Renderer no longer walks the scene graph; reads per-frame `RenderList` (`gpu/render-list.ts`, from `render/extract.ts`). Later render bundles, single large buffers, Worker / OffscreenCanvas rendering all sit on this boundary—renderer moves without touching game code.

### Phase 0: make costs visible (partly done)

- Existing: `pnpm bench` (`scripts/bench.mjs`: fixed cameras, alternate, median, `--uncapped`, `--dpr`, `--variant`), `__stats()` `cpuMs` (extract / prepare / encode / copy canvas / submit), `perf.cpuMs` (sim / render), `commands`, `allDraws`, `pipelineChanges`, `writeBuffers`.
- **Conclusion: GPU-bound, not CPU.** Locked 60: CPU ~1.6–1.8 ms/frame (sim 0.3–0.5, extract 0.4–0.6, prepare 0.3, encode 0.3–0.6), far from 8.3 ms; uncapped, stages stretch to 5–50 ms waiting on GPU (copy canvas or encode). ~1,400–1,900 commands, 50–60 pipeline changes, ~45 `writeBuffer`/frame—not the problem.
- So **phase 2 (GPU) before phase 1 (CPU submit)**: TAA / TAAU vs MSAA, resolution and post cost, shadow cache first; phase 1 when GPU is down and CPU is hot again.
- Full-frame GPU time works (`gpu/gpu-timer.ts`, `__stats().gpuMs`, `pnpm bench` prints `gpu p50 / p95 ms` and per-round min–max). Old “timestamp unreliable” was overlapping passes on Apple GPU—per-pass not additive; span from first pass start to last pass end is trustworthy (skips shrink world/shadow as expected). Round-to-round GPU p50 noise ~±0.3–0.8 ms; uncapped fps swings more. Per-pass cost still via `?skip=` + GPU span.
- Dynamic resolution uses display refresh (up to 120 Hz) and GPU time (`gpu/dyn-res.ts`)—see docs/design-notes.md.
- Per-pass cost: `?skip=` skips passes (renderer: `shadow`, `reflection`, `sky`, `world`, `viewmodel`; post: pass name or instance id, e.g. `ao`, `vol`, `down,up,streak`, `motion`); runtime `__G.render.gpu.setSkip([...])`. Measure with **paired alternate**: same page toggles full/skip every 2.5 s, compare GPU span medians (`gpuMs.span.p50`), wait for quiet machine (load &lt; 6 for 2 min after 1 min).
  - Measured (1280×720, DPR 1, MSAA 4×, docs/design-notes.md): GPU 7.4–8.2 ms/frame; skip whole scene saves 2.6–5.6 ms, whole post ~1.4 ms, skip all ≈ full frame (little GPU idle). Separable: scene geo ~2.3 ms, gun/hands ~1.1 ms, planar reflection when sea visible ~2.6 ms; other singles &lt;1 ms. Apple GPU overlaps passes—single skip undercounts; sum of singles &lt; group.
  - Old uncapped-fps numbers (scene geo ~8.5 ms, post total ~7–8 ms, shadow ~2.9 ms, reflection ~2.3 ms) **void**: post actually ~1.4 ms.
  - Two reflections (quay ground, sea, `world/mirror.ts`); `?skip=reflection` skips both; sea draws only water-edge and far side, quarter res, every third frame (docs/design-notes.md).

> **Decision**: GPU-side work (TAA / TAAU, rest of phases 1–2) limited upside on this machine and may hurt quality—**paused**.
> Do phase 3 (load and “faster next time”: Service Worker cache, procedural result cache, idle-time work without frame hitches). TAA lessons in docs/design-notes.md.

### Phase 1: CPU submit (M, first half done)

- **Done (docs/design-notes.md)**:
  - Paired pass benchmark script in `scripts/pass-costs.mjs` (`pnpm bench:passes`);
  - **GPURenderBundle** record/cache/replay for static opaque world (`gpu/scene-draw.ts`, invalidate on resource/env/sample changes);
  - Opaque world and shadow sorted `renderOrder → pipeline → material → geometry`; encoder dedupes redundant `setPipeline` / `setBindGroup` / `setVertexBuffer` / `setIndexBuffer`; hot paths zero alloc (`planesOf`, `writeNormalMatrix`, pack, bucketing);
  - Measured (DPR 1, `?dynres=0`, 3-round alternate median): commands −18%–68% (yard 2,618 → 827), pipeline changes −40%–80% (yard 88 → 18).
- **Done (docs/design-notes.md)**:
  - `objectBuffer` from `UNIFORM + hasDynamicOffset` to single large `read-only-storage` (`array<Obj>`); main scene `static` / `skinned` and `GPURenderBundle` bind group 1 once per pass, `firstInstance = p.slot`; `instanced` and custom materials reuse dynamic offset view;
  - Measured (DPR 1, `?dynres=0`, 3-round alternate median): yard / shedW / stacks commands −18.5%–46.3%, GPU p50 flat—prep for phase 2 compute cull + `drawIndexedIndirect`.
- **Done (docs/design-notes.md)**:
  - Fix `scene-draw.ts` `setSampleCount(1)` end-of-frame reset clearing 4× MSAA `worldBundle`—bundles hit across frames;
  - `render/extract.ts` hot path zero alloc (reuse per-material `Surface` / `textures` / `customData`, `writeUvTransformRows` in place, reuse traversal sets);
  - Measured (DPR 1, `?dynres=0`, 3-round alternate median): yard / shedW / shedE / quay GPU p50 −1.2–1.9 ms to **6.0–7.5 ms** (p95 −3.0–3.6 ms to **8.0–8.4 ms**).
- **Done (changelogs/2026-11-28-audit-and-optimizations.md)**:
  - Allocate static opaque world `slot` indices first in `scene-draw.ts` so transient dynamic draws never shift static slots and invalidate `worldBundle`; cache per-frame `computeStaticShadowSig`; add identity fast-path in `writeNormalMatrix`;
  - Replace extra full `extractScene()` calls in reflection pre-passes with lightweight `collectVisibleOwners()`;
  - Preserve indexed geometries across `core/geometry-merge.ts`, `props/kit.ts` (`boxGeometry`), and mixed static merges in `core/prelude.ts` (avoiding 3–6× `.toNonIndexed()` vertex bloat); freeze `matrixAutoUpdate = false` on merged static chunks and split harbour/inland skylines into regional/quadrant batches for frustum culling;
  - Zero-alloc hot paths for particles (`store`/`layer`/`rigid` dirty flag), `mooring.ts`, `Skeleton.update()`, and `physics.lineOfSight()` (any-hit early-out); deduplicate `lurcher.ts` raycasts; silent boarding countdown HUD updates to avoid `offsetWidth` reflows (real hardware GPU `pnpm bench` numbers pending).
- **Todo**:
  - Game sim in **Worker**; render on **OffscreenCanvas** in another Worker; main thread input only.

### Phase 2: GPU (M–L)

- **TAA / TAAU** replace MSAA 4× + FXAA: internal ~0.67–0.75 res, temporal upscale. Biggest step toward 120. Rain and particles need reactive mask.
  - Tried on Apple M3, **not adopted**: unstable gain (TBDR makes MSAA cheap), 0.75 / 0.85 upscale visibly soft. Notes and code in docs/design-notes.md; worth retest on discrete GPU.
- Compute **frustum + Hi-Z occlusion** → `drawIndexedIndirect` (multi-draw-indirect not standard—loop per material bucket).
  - On Apple GPU compute frustum + full-scene `drawIndexedIndirect` (`instanceCount = 0`), **deferred**: without `multiDrawIndirectCount`, state changes on culled draws + compute→indirect barrier **slower** GPU p50 by 0.5–4.0 ms (docs/design-notes.md); retry when MDI Count standardizes or static scale grows.
- **Done (docs/design-notes.md)**: static chunk **LOD** (closed containers: 55 m+ use 12-tri box, omit mm detail; integrated in 24 m merge, same draw calls; 32 chunks 77,144 → 30,040 tris, −61.1%). 5 cameras GPU p50 down (stacks 10.7 → **8.8 ms**, −17.8%, p95 15.8 → **12.5 ms**; yard 8.2 → **7.3 ms**). Cranes etc. can reuse `lod1Geometry` / `lod1Omit`.
- **Done (docs/design-notes.md)**: `shader-f16` post when adapter supports (`down` / `up` / `streak` / `blur` / `vol` color/weights `f16`, coords/depth `f32`, fallback `f32`), no visible loss, 4/5 cameras GPU p50 −0.1–0.9 ms.
- **Done (docs/design-notes.md)**: static shadow caster cache (`staticShadowMap` + `copyTextureToTexture` + `depthLoadOp: 'load'` for dynamic only, invalidate on LVP/static xform hash). DPR 1 / `?dynres=0` / 3-round median: GPU p50 −1.6–4.5 ms (−12%–32%), yard / quay commands ~−70%.
- **Done (docs/design-notes.md)**: PBR fragment hot path (uniform-gated `sunShadow` skip viewmodel/unlit/no-shadow, single `envSample`, reuse `normalTex` sample count, Vogel disk constants, point-light distance/backface early-out, one `dfgApprox`). DPR 1 / MSAA 4× / `?dynres=0` all 5 cameras GPU p50 **6.7–7.4 ms** (within 8.3 ms 120 budget; stacks 10.9 → 7.0 ms, −36%).
- **Done (docs/design-notes.md)**: opaque sort by bounding-sphere center (fix 24 m merged chunk distance when translation 0) and 16 m coarse depth buckets near→far (Early-Z, stable `worldBundle`). stacks GPU p50 10.5 → **9.6 ms** (−8.6%), p95 14.2 → **11.9 ms** (−16.2%).
- **Done (changelogs/2026-11-28-audit-and-optimizations.md)**:
  - Move sky dome after opaque geometry and before transparents with `depthCompare: 'less-equal'` for Early-Z; short-circuit clouds below horizon;
  - Switch shadow PCF to hardware 2×2 bilinear `textureSampleCompareLevel` (12-tap near / 8-tap far Vogel); move `sunShadowEval()` after alpha `discard` with backface gate; gate triplanar axis samples (> 0.005);
  - Convert 9×9 `localLum` (`rgba16float`) to separable 9+9 (`localLumH` + `localLum`, `r16float`); narrow AO targets to `rg8unorm`; hoist ortho shadow matrix in `vol.wgsl` and wire quality `volSteps`; forward all `interiorBoxes` (up to 4) to `vol` and `composite` (fixes indoor wet-SSR bleed) and skip duplicate full-res ground SSR when planar reflection is active; cache pass params in `post.ts` to skip redundant `writeBuffer`, skip `motion` on stationary camera, and skip bloom `up`/`streak` when disabled;
  - Consolidate shadows + dual reflections + mip gen + world + viewmodel + post into **1 `queue.submit()`** per frame; skip redundant 16 MB static shadow copy when no dynamic casters are visible; drop unused `TEXTURE_BINDING` on MSAA color; wire quality presets (`msaa` / `volSteps` / `motionBlur` / `bloom` / `planar`) to GPU (real hardware GPU `pnpm bench` pending).

### Phase 3: Load and “faster next time” (S–M)

> **Progress (phase paused here)**: Service Worker precache + `_headers`, second visit 0 KB network, offline play; ground height/normal maps in IndexedDB (`core/bake-cache.ts`). Ready 1.83 s → 1.07 s. No long main-thread tasks first 10 s in-game.
> **Follow-up (changelogs/2026-11-28-audit-and-optimizations.md)**: Removed unused Tailwind v4, trimmed non-Latin font subsets & consolidated variable font (`.woff2` 24 → 8), restricted SW `PRECACHE` to entry static import closure (82 → 14 files; entry JS ~94 → 62 kB); parallelized `loadBakeCache()` with render import, fixed multi-map cache pruning & cleared in-memory copies post-boot; batched all 3 baker mip chains into 1 `queue.submit()`.
> ~0.4 s left is prop spawn: outputs material/collision/text mesh trees—persist needs full-tree serialize/restore, large change, limited gain—**deferred**. Interior probe (~0.1 s GPU) in-game causes hitches—**not done**. docs/design-notes.md.

- **Service Worker + PWA**: hash-precache static assets (cache-first), offline, installable.
- **Procedural result cache**: ~1.77M tri mesh and 161 procedural textures (stats at migration start) regenerated every boot. Store by hash of generator version + params in **OPFS / IndexedDB**.
- **Pipeline precompile**: `createRenderPipelineAsync` parallel at startup, not first-frame hitch.
  - Tried, **deferred**: capped 60, first explosion +8 pipelines no drop; uncapped spikes on 2nd/3rd explosion without new pipelines—not compile. docs/design-notes.md.
- **On-demand and idle load**: near-player first; rest, `fx-synth`, distant LOD via `scheduler.postTask({ priority: 'background' })` / `requestIdleCallback` / `scheduler.yield()` after enter.
- If phase 0 shows generation hot, move mesh/texture gen to Rust/wasm (SIMD + threads) or WGSL compute (`tech-selection.md`).

### Phase 4: Visual ceiling (aligned with `aaa-gap-analysis.md`)

Rain surfaces (wetness, puddles, ripples, rain occlusion) → froxel volumetric fog → contact shadows → baked probe GI → SSR → clustered lights. Each item must show cost in phase 0 panel and stay within 120 FPS budget.

## Principles

- Every perf change: before/after benchmark (same conditions, alternate, median).
- No permanent quality cuts for FPS: knobs only via quality tiers and auto downshift.
- Measure first: don’t optimize without hotspot data.
