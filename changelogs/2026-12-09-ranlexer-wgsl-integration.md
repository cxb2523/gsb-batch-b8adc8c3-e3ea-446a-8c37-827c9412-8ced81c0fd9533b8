# 2026-12-09 — Integrate `ranlexer/wgsl` (`0.1.0`) for Static Lint, Uniform Layout Contracts & `wesl-plugin` Reflection

## 1. Context

After landing PR #62 (official `wesl-plugin/vite` + `wgslender.validate()`), Cordon still relied on a 79-line hand-rolled regex test (`src/engine/gpu/wgsl-smoothstep.test.ts`) for `smoothstep` edge ordering and had no automated CPU/GPU uniform struct byte-layout assertions (`FROXEL_U_FLOATS = 240`, `SKY_BYTES = 192`). With `ranlexer@0.1.0` published to npm, we can replace the regex test and close the CPU/GPU reflection gap cleanly using `devDependencies` only.

## 2. Thinking and Evaluation

| Option                                                                        | Decision   | Reason                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Keep hand-rolled regex `wgsl-smoothstep.test.ts` + manual uniform byte checks | Rejected   | Duplicated regex logic, no shadowing/binding lint, and no automated guard if a WGSL struct changes size                                                                                                |
| Adopt `ranlexer@^0.1.0` (`devDependencies` only) via `ranlexer/wgsl`          | **Chosen** | Zero runtime bundle cost; replaces regex guard with AST/token-based `lintWgsl()`, locks `FroxelU` (960 B) & `SkyU` (192 B) via `reflectWgsl()`, and hooks `ranlexerReflectExtension()` into `viteWesl` |

## 3. Approach

- Installed `ranlexer@^0.1.0` as a `devDependency` (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`).
- Wired `ranlexerReflectExtension()` into `viteWesl({ extensions: [staticBuildExtension, ranlexerReflectExtension()] })` in `vite.config.ts` and added `*.wesl?reflect` ambient types in `src/wesl-env.d.ts`.
- Replaced `src/engine/gpu/wgsl-smoothstep.test.ts` with `lintWgsl()` + `reflectWgsl()` assertions inside `src/engine/gpu/wgsl-validate.test.ts`:
  - `lintWgsl()` checks every `.wgsl`/`.wesl` file and every assembled shader for `no-reverse-smoothstep`, `no-struct-shadowing`, and `no-duplicate-binding`.
  - `reflectWgsl()` and `./wgsl/post/froxel-inject.wesl?reflect` verify `FroxelU` (960 bytes, align 16, 5 bindings, `cs_inject` workgroup `[8, 8, 1]`) and `Sky` (192 bytes, 3 bindings).
- Simplified `package.json` `check:wgsl` to `vitest run src/engine/gpu/wgsl-validate.test.ts`.

## 4. Problems and Fixes

- Initial test assertion assumed `cs_inject` workgroup `[4, 4, 4]`; `reflectWgsl()` reported the actual `[8, 8, 1]` from `froxel-inject.wesl`, confirming reflection accuracy.

## 5. Verification

- `pnpm fmt && pnpm check`: `fmt:check`, `lint`, `typecheck`, and full `vitest` suite (101 test files, 572 tests) all passed.
- `pnpm check:wgsl`: 5/5 tests passed in ~600 ms.
- `pnpm build`: clean production build with `viteWesl` + `ranlexerReflectExtension()`.

## 6. Leftovers

- Expand `reflectWgsl()` layout assertions to `post` and `scene` uniform structs as those shader families migrate to `.wesl`.
