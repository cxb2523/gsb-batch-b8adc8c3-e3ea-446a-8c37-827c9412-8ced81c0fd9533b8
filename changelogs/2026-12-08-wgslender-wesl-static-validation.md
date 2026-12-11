# 2026-12-08 — Remove Custom wgslMinify; Adopt WESL Modular Linking/DCE & Static WGSL Validation

## 1. Context

In Wave 1 (`changelogs/2026-12-06-wave1-bundle-wgsl-async-post.md`), we added a hand-rolled regex Vite plugin (`build/wgsl-minify.ts`) to strip comments and whitespace from `.wgsl?raw` imports during `vite build`. While functional for simple comments, regex-based WGSL manipulation is brittle against WGSL's spec rules (nested block comments `/* /* ... */ */`, `//` inside block comments, token boundaries) and adds a custom build step that diverges production shader line numbers from dev. Meanwhile, shader syntax/type errors were only caught late during Playwright `?shadercheck=1` in Chromium, and shared WGSL snippets were still concatenated manually in TypeScript.

## 2. Thinking and Evaluation

| Option                                                                             | Decision | Reason                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep hand-rolled regex `build/wgsl-minify.ts`                                      | Rejected | Fragile on nested WGSL block comments and spec edge cases; unnecessary custom build code once gzip/brotli compresses whitespace anyway                                |
| Keep custom Vite plugin wrapping `wgslender.minify()`                              | Rejected | Still maintains a custom Vite plugin & dev/prod shader divergence for marginal gzip savings (~14 kB on an 875 kB engine chunk)                                        |
| Delete `build/wgsl-minify.ts`; use `wesl` + `wesl-plugin` + `wgslender.validate()` | Chosen   | Zero custom WGSL build plugins; industry-standard WESL modular imports & build-time DCE; sub-second static f32/f16 shader validation in `pnpm test`                   |
| Run native `naga-cli` / `tint` binary in CI                                        | Deferred | Requires platform-specific native binaries or Rust toolchain in CI; `wgslender` (WASM, CC0-1.0, validated against Dawn Tint tests) runs everywhere in Node in ~170 ms |

## 3. Approach

- **Removed custom `wgslMinify` plugin**:
  - Deleted `build/wgsl-minify.ts` and `build/wgsl-minify.test.ts`; removed `wgslMinify()` from `vite.config.ts`.
  - Dev and production now load identical WGSL strings with 1:1 compiler line numbers.
- **WESL modular linking + Dead Code Elimination (`wesl@0.7.31` + `wesl-plugin@0.6.81`, MIT)**:
  - Added `wesl.toml` (`edition = "2026_pre"`, `root = "src/engine/gpu/wgsl"`, `include = ["src/engine/gpu/wgsl/**/*.w[eg]sl"]`) and `src/wesl-env.d.ts` (`*.wesl?static`).
  - Wired `viteWesl({ extensions: [staticBuildExtension] })` in `vite.config.ts`.
  - Migrated `src/engine/gpu/wgsl/post/froxel-inject.wgsl` → `froxel-inject.wesl` with `import package::sky::horizon::horizonColorP;`, replacing manual string concatenation in `src/engine/gpu/froxel.ts`.
- **Static WGSL compilation & semantic validation (`wgslender@1.6.0`, CC0-1.0)**:
  - Added `src/engine/gpu/wgsl-validate.test.ts` running `wgslender.validate()` on every assembled shader in `allShaderSources(false)` (f32) and `allShaderSources(true)` (f16), plus an end-to-end WESL `link()` + DCE + `validate()` test.
- **Engineering & guard updates**:
  - Updated `src/engine/gpu/wgsl-smoothstep.test.ts` so `walkWgsl` scans both `.wgsl` and `.wesl` files.
  - Added `pnpm check` (`fmt:check` + `lint` + `typecheck` + `test`) and `pnpm check:wgsl` (sub-second `wgsl-validate` + `wgsl-smoothstep`) scripts to `package.json`.
  - Updated `AGENTS.md`, `src/engine/render/WEBGPU.md`, and `changelogs/README.md`.

## 4. Problems and Fixes

- **Local variable shadowing module-scope struct (`post/ssao.wgsl`, `post/composite.wgsl`)**: `wgslender.validate()` reported `operator '-' requires numeric types, got 'vec3<f32>' and 'P'` because `let P = ...` shadowed `struct P` from `post/uniforms.wgsl`. Renamed local `P` → `vp` in both files.
- **Half-open function-body splicing in `bake/`**: `paint-head.wgsl`, `paint-tail.wgsl`, `hazard-head.wgsl`, `hazard-tail.wgsl`, and bare-statement `n3.wgsl` were not standalone WGSL modules. Refactored `n3.wgsl` into `struct N3Out` + `fn evalN3(...) -> N3Out` and consolidated `paint.wgsl` and `hazard.wgsl`, updating `src/engine/gpu/bake-shaders.ts`. Every file under `src/engine/gpu/wgsl/` is now a syntactically valid top-level module.
- **`wesl.toml` schema mismatch**: `wesl-plugin`'s README showed `weslRoot` / `weslFiles`, while `wesl-plugin@0.6.81` reads `root` and `include` (`defaultWeslToml`). Updated `wesl.toml` to match the implementation.

## 5. Verification

- `pnpm check:wgsl`: `wgsl-validate.test.ts` (3/3) + `wgsl-smoothstep.test.ts` (2/2) passed in <1s.
- `pnpm check` (`fmt:check` + `lint` + `typecheck` + `test`): all 102 test files / 572 tests passed, 0 lint warnings/errors, 0 type errors.
- `pnpm build`: clean production build with `viteWesl`.
- GitHub Actions PR #62: `ci/fmt`, `ci/lint`, `ci/typecheck`, `ci/test`, and `ci/e2e` verified.

## 6. Leftovers

- Remaining `?raw`-concatenated shader families (`post-shaders.ts`, `sky-shaders.ts`, `bake-shaders.ts`, `scene-shaders.ts`) can be migrated incrementally to `.wesl?static` / `@if(...)` conditional compilation without rushing a risky big-bang rewrite.
