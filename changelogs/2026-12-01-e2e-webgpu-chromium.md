# 2026-12-01 — E2E WebGPU on full Chromium (CI)

## Context

Main CI looked red after source-chrome merges. Run
[46616596039](https://github.com/chaxus/cordon/actions/runs/46616596039) was
**cancelled** by `concurrency.cancel-in-progress` when a newer push landed, so
the aggregate `check` job failed with `e2e=cancelled` — not an assertion
failure. The superseding run’s e2e job stayed on `pnpm test:e2e` for many
minutes with no per-test output. Locally, Playwright defaulted to
`chrome-headless-shell`, which does not give a usable WebGPU adapter; boot never
reached `#boot.done`, matching the CI hang pattern. Prior changelogs already
noted SwiftShader/`Device was destroyed` on weak software GPUs; this pass is
about making CI actually drive WebGPU.

## Thinking and evaluation

| Option                                                                | Verdict  | Why                                                                  |
| --------------------------------------------------------------------- | -------- | -------------------------------------------------------------------- |
| Ignore cancelled run; wait for next green                             | Rejected | Latest main e2e still hung; no recent successful `ci` on main        |
| Drop e2e from required `check`                                        | Rejected | Loses shader + playable smoke gate                                   |
| Keep headless_shell; only add more flags                              | Rejected | Playwright docs: WebGPU needs full Chromium (`channel: 'chromium'`)  |
| `channel: 'chromium'` + SwiftShader Vulkan flags + fail-fast `#fatal` | Chosen   | Matches known-good WebGPU CI configs; fail fast if GPU dies mid-boot |
| Install Google Chrome via apt in Actions                              | Deferred | Playwright’s Chromium channel is enough if SwiftShader works         |

## Approach

- `playwright.config.ts`: `channel: 'chromium'`, shared WebGPU launch options,
  `reuseExistingServer: !CI` (avoid hitching a foreign process on `:4173`),
  list+github reporters so Actions logs show per-test progress.
- `e2e/webgpu.ts`: shared `WEBGPU_CHROME_ARGS` / `webGpuLaunchOptions` and
  `waitUntilBooted` that throws if `#fatal` appears.
- Specs import the shared launch options and boot waiter.

## Problems and fixes

- Local false negative: `:4173` was serving atlas (`reuseExistingServer: true`
  under `CI=1`). Fix: never reuse in CI.
- Pipe `EXIT:$?` after `tee` reported 0 while tests failed (tee’s status). Use
  `set -o pipefail` when checking locally.
- After Chromium worked, `?shadercheck=1` reported Tint errors: `smoothstep`
  with `low >= high` (legacy GLSL-style reverse edges). Newer Chromium rejects
  them. Rewrote numeric reverse calls as `(1.0 - smoothstep(high, low, x))` in
  bake / post / rain-splash / scene-draw WGSL.
- Regression deploy waited only 1.5s into a 3.5s intro, so gamepad / device-lost
  probes never saw `playing` on slow software GPU. Shared `deployAndPlay` now
  waits for `[data-act="deploy"]`, calls `__skipIntro`, and checks `#fatal`
  while polling for `playing`.
- Review follow-up:
  - Fixed 11 remaining runtime reverse-edge `smoothstep(low > high)` expressions
    (WGSL undefined behavior that Tint does not reject at compile time) in
    `bake/{chainlink,concrete,glass,prelude,rust}.wgsl` and `water/sea.wgsl`.
  - Scoped SwiftShader flags in `e2e/webgpu.ts` to `CI` / `WEBGPU_SWIFTSHADER=1`
    so local runs keep hardware WebGPU instead of forcing CPU software rendering.
  - Removed redundant per-file `test.use({ launchOptions })` in e2e specs
    (already configured globally in `playwright.config.ts`).
- PR CI: 7/8 e2e; `shadercheck` still timed out after a fire-and-forget loop with
  per-module 20s races (worst case 62×20s ≫ poll budget) while competing with
  the frame loop on SwiftShader. Fix: **await** the full compile pass inside
  `createGpuRenderer` before the animation loop, 8s/module + 120s wall budget,
  `done` in `finally`; e2e only asserts after boot (check already finished).

## Verification

- Local with full Chromium + SwiftShader: playable 2/2; regressions gamepad /
  sea / bolts / device-lost green; shadercheck re-run after smoothstep rewrite.
- Review follow-up verified locally: `pnpm typecheck`, `pnpm lint`,
  `pnpm fmt:check`, `pnpm test`.
- Not verified until next PR CI: full 8/8 on `ubuntu-latest` after awaiting
  shadercheck before the frame loop.

## Leftovers

- Playwright browser cache in Actions still deferred (`ci-parallel` leftover).
