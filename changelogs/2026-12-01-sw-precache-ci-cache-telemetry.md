# 2026-12-01 — SW engine precache, explicit engine chunk, CI Playwright cache, and GA4 funnel events

## Context

A post-build audit of `dist/` and `.github/workflows/ci.yml` surfaced four high-ROI issues:

1. `build/service-worker.ts` walked only static `item.imports` from `index`, missing `src/main.ts`'s dynamic `import('./engine')` and leaving `engine`, `prop-builders`, `level-kit`, and `fx-synth` out of `dist/sw.js` `PRECACHE`.
2. `build/chunks.ts` did not name `src/engine/`, so Rollup merged the ~900 KB WebGPU engine into a chunk named `icon--*.js`.
3. `.github/workflows/ci.yml` re-downloaded Chromium on every `e2e` run (deferred leftover from `ci-parallel` / `e2e-webgpu-chromium`).
4. As a single-page WebGPU game, GA4 pageviews alone could not distinguish WebGPU-unsupported drop-offs, boot times, mission starts, or completions.

## Thinking and evaluation

| Option                                                                  | Verdict  | Why                                                                            |
| ----------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------ |
| Precache all `assets/*.js` in `sw.js`                                   | Rejected | Would precache 15+ lazy `ranui` icon chunks never needed at boot               |
| Explicitly name `engine` chunk + precache `CORE_CHUNKS` closure         | Chosen   | Clean `engine-*.js` output; guarantees offline boot without icon bloat         |
| Cache `~/.cache/ms-playwright` keyed by `pnpm-lock.yaml` in CI          | Chosen   | Skips Chromium download on cache hit; runs `install-deps` only when hit        |
| Merge `fmt`/`lint`/`typecheck` jobs into one                            | Deferred | Preserves existing job names while PR #44 is open and avoids branch-rule churn |
| Add 4 lightweight GA4 funnel events via `trackEvent` in `src/analytics` | Chosen   | Zero external deps; no-ops in dev/tests; answers real drop-off & boot metrics  |

## Approach

- `build/service-worker.ts`: seed precache BFS with `CORE_CHUNKS` (`index`, `chrome`, `prop-builders`, `level-kit`, `fx-synth`) plus `item.dynamicImports` from the entry chunk (`./engine`), leaving lazy `ranui` icon chunks on-demand.
- `.github/workflows/ci.yml`: cache `~/.cache/ms-playwright` with `actions/cache` (pinned v4 SHA) keyed on `pnpm-lock.yaml`.
- `src/analytics.ts`, `src/engine/boot.ts`, `src/engine/systems/game.ts`: add `trackEvent()` and emit `webgpu_unsupported`, `boot_ready`, `mission_deploy`, and `mission_complete`.

## Problems and fixes

- Forcing `/src/engine/` into a manual `engine` chunk in `build/chunks.ts` triggered Rollup circular chunk warnings (`prop-builders <-> engine` and `engine <-> level-kit`). Reverted `build/chunks.ts` and instead walked `item.dynamicImports` from the entry chunk in `build/service-worker.ts` — zero circular warnings and full engine precache.
- `dist/sw.js` previously precached only `chrome` and `index`; verified after the change that the dynamic engine chunk plus `prop-builders`, `level-kit`, and `fx-synth` are all listed in `PRECACHE` while lazy icon chunks remain excluded.

## Verification

- `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check`, `pnpm build` (zero circular chunk warnings), and `pnpm test` (95/95 files, 557/557 tests) all passed locally.
- Verified `dist/sw.js` `PRECACHE` includes all core engine chunks and excludes lazy icon chunks.

## Leftovers

- Add a fast Vitest WGSL static guard for reverse-edge `smoothstep` once PR #44 merges.
- Consider splitting 2,000+ line core modules (`stubs.ts`, `weapon/create.ts`, `audio.ts`, `hud/index.ts`, `game.ts`) in dedicated refactor PRs.
