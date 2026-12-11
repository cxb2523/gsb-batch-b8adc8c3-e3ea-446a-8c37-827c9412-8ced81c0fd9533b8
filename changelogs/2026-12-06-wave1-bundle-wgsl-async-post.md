# 2026-12-06 — Wave 1 Optimization: Lazy Locale Chunks, Build-Time WGSL Minification & Parallel Async Post Prewarm

## 1. Context

Following the structural refactorings on `main` (`d9b9ba4`), a production build audit showed three low-risk, high-leverage opportunities to shrink initial download size and eliminate first-frame shader compilation stalls without trading off any visual quality:

1. **Static 8-locale bundle**: `src/i18n/messages.ts` statically imported all 8 locale catalogs (`136.5 KB` raw text), inflating the initial boot shell `chrome` chunk to `150.86 kB` (`50.48 kB` gzip) even though a player only ever uses English + their active language.
2. **Unminified WGSL in production JS**: 87 `.wgsl?raw` shaders (`176.5 KB` raw) were embedded verbatim with comments and indentation inside the main engine bundle (`902.99 kB` / `315.62 kB` gzip).
3. **Synchronous frame-1 post-processing shader compilation**: `src/engine/gpu/post.ts` compiled all 16 post-processing pass variants lazily and synchronously via `device.createRenderPipeline()` on the first rendered frame.

## 2. Thinking and Evaluation

| Option                                                                                               | Status                  | Rationale                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep `en` eager + dynamically `import()` the 7 non-English locales                                   | **Chosen**              | Zero English fallback breakage (`translateFor('en', ...)` stays synchronous), cuts `chrome` by 68.3%, and caches the active locale chunk via SW `/assets/` cache-first.           |
| Build-time Vite plugin stripping WGSL comments & redundant whitespace (`apply: 'build'`)             | **Chosen**              | WGSL has no string literals so comment stripping is syntactically exact; keeps dev/test WGSL untouched for 1:1 compiler line numbers while saving `36.9 kB` raw (`16.9 kB` gzip). |
| Parallel `post.prewarm()` using `device.createRenderPipelineAsync()` during `createWebGpuRenderer()` | **Chosen**              | Compiles all 16 post pass variants concurrently across CPU cores during boot instead of stalling frame 1; falls back cleanly to sync `createRenderPipeline` when absent in mocks. |
| Force catch-all `/src/engine/` chunk name in `build/chunks.ts`                                       | **Rejected**            | Produced a Rollup `Circular chunk: engine -> level-kit -> engine` warning; keeping Rollup's acyclic split avoids circular chunk overhead.                                         |
| Add Geometric Specular AA in `scene/draw.wgsl`                                                       | **Already Present**     | Inspection of `src/engine/gpu/wgsl/scene/draw.wgsl:425-426` confirmed `dpdx(N)`/`dpdy(N)` specular AA was already implemented on `main`.                                          |
| Top-down Rain Occlusion Depth map, Compute Froxel Fog, Audio Occlusion, Worker + OffscreenCanvas     | **Deferred (Wave 2/3)** | Larger architectural/shader changes planned as separate benchmarked PRs.                                                                                                          |

## 3. Approach

- **`build/wgsl-minify.ts` (new), `build/wgsl-minify.test.ts` (new), `vite.config.ts`**:
  - Implemented `minifyWgsl()` stripping `/* ... */` block comments, `// ...` line comments, leading/trailing indentation, repeated spaces, and blank lines for `.wgsl?raw` imports during `vite build`.
- **`src/i18n/messages.ts`, `src/i18n/index.ts`, `src/i18n/messages.test.ts`, `build/chunks.ts`, `build/service-worker.ts`**:
  - Kept `en` synchronously bundled; converted `zh-CN`, `ja`, `es`, `pt`, `ko`, `de`, and `fa` to on-demand dynamic `import()` loaders (`loadLocaleCatalog()`).
  - Updated `initAppI18n()` and `setLocale()` to trigger `ensureLocaleLoaded()` and notify `onLocaleChange` listeners immediately when the lazy catalog arrives so the boot shell and HUD repaint seamlessly.
  - Excluded non-English `/src/i18n/locales/*.ts` files from the `chrome` manual chunk so Rollup emits 7 standalone lazy chunks (`13.8–19.4 kB` raw / `5.7–6.4 kB` gzip each).
  - Updated `src/i18n/messages.test.ts` to preload all 8 locales in `beforeAll` so key/placeholder parity checks remain exhaustive.
- **`src/engine/gpu/post.ts`, `src/engine/gpu/renderer.ts`**:
  - Extracted `buildPipeDesc()` in `createPost` and added `prewarm(): Promise<void>` compiling all 16 post-processing pass/format variants concurrently via `Promise.all(...device.createRenderPipelineAsync(...))`.
  - Awaited `post.prewarm()` inside `createWebGpuRenderer()` right after `post.resize()`.

## 4. Problems and Fixes

- **`PostPassName` mismatch in `post.ts`**: Initial `prewarm()` list used `'ssao'` and `'viewmodel'`; fixed to exact `'ao'` and removed non-post `'viewmodel'`, and added `prewarm(): Promise<void>` to the `Post` type.
- **`oxlint` `unicorn/prefer-string-starts-ends-with` warning in `build/wgsl-minify.ts`**: Replaced `/\.wgsl\?raw$/.test(id)` with `id.endsWith('.wgsl?raw')`.
- **Rollup circular chunk warning (`engine -> level-kit -> engine`)**: Removed the catch-all `/src/engine/` manual chunk override in `build/chunks.ts` so the production build completes with zero Rollup warnings.

## 5. Verification

- `pnpm typecheck` (`tsc --noEmit`): **PASS**.
- `pnpm lint` (`oxlint --deny-warnings src e2e scripts build`): **PASS** (0 warnings, 0 errors across 374 files).
- `pnpm test` (Vitest): **98 / 98 test files passed (564 / 564 tests)**, including new `build/wgsl-minify.test.ts` and updated 8-locale `src/i18n/messages.test.ts`.
- `pnpm build` (before `d9b9ba4` → after Wave 1):
  - `chrome`: `150.86 kB` (`50.48 kB` gzip) → **`42.86 kB` (`15.99 kB` gzip)** (`-108.00 kB` raw / `-34.49 kB` gzip, **−68.3%**)
  - Main engine chunk: `902.99 kB` (`315.62 kB` gzip) → **`866.10 kB` (`298.75 kB` gzip)** (`-36.89 kB` raw / `-16.87 kB` gzip)
  - Boot shell (`index` + `chrome`): `221.81 kB` (`66.53 kB` gzip) → **`112.72 kB` (`31.48 kB` gzip)** (**−52.7% gzip**)
  - Total core JS (English boot): `1,467.26 kB` (`501.39 kB` gzip) → **`1,321.28 kB` (`449.14 kB` gzip)** (**`-145.98 kB` raw / `-52.25 kB` gzip**)
  - Zero Rollup warnings.
- Not verified in this headless VM: real-GPU `pnpm bench` startup ms delta for `post.prewarm()` (requires hardware WebGPU adapter).

## 6. Leftovers

- Wave 2 candidates: one-time `512×512` top-down Rain Occlusion Depth bake (dry areas under overhangs/containers/cranes), ray-occluded spatial audio lowpass, and font subset trimming.
- Wave 3 candidates: Compute Froxel Volumetric Fog (`160×90×64`) and Worker + `OffscreenCanvas` rendering.
