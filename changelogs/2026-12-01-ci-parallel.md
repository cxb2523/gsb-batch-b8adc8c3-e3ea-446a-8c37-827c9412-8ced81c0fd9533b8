# 2026-12-01 — Parallel CI jobs

## Context

`.github/workflows/ci.yml` ran one `check` job with steps in series: `fmt:check` → `lint` → `typecheck` →
`test` → `build` → Playwright install → `test:e2e`. Wall time was dominated by the long tail (build + e2e) after the
cheap checks had already finished. Goal: cut PR wait time by overlapping independent work.

## Thinking and evaluation

| Option                                                    | Verdict  | Why                                                                                      |
| --------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| Keep one job; only parallelize Playwright workers         | Rejected | e2e already `workers: 1` for stability; does not help fmt/lint/typecheck/test wait time  |
| Five parallel jobs + aggregate `check`                    | Chosen   | Independent installs; wall clock ≈ slowest job (e2e); keep a single required status name |
| Composite action to DRY setup                             | Deferred | More files for little gain; pin digests stay duplicated for now                          |
| Cache Playwright browsers across runs                     | Deferred | Helps e2e minutes further; separate change                                               |
| e2e job runs full `pnpm build` (includes typecheck again) | Rejected | typecheck already a sibling job; e2e uses `pnpm exec vite build` for `dist/` only        |

## Approach

- Split CI into `fmt`, `lint`, `typecheck`, `test`, and `e2e` jobs that start together (each: checkout, pnpm, Node 22
  with pnpm cache, install, then one concern).
- `e2e`: `vite build` → Playwright Chromium → `pnpm test:e2e` with `CI=true`.
- Aggregate job `check` with `needs: [fmt, lint, typecheck, test, e2e]` and `if: always()` fails unless every dependency
  result is `success` (preserves the historical job name for any status that required `check`).

## Problems and fixes

- None yet in this change; first parallel run will confirm Actions concurrency and cache behavior under the account’s
  spending limits (earlier reds on main were sometimes “job never started” for billing).

## Verification

- YAML reviewed against previous pin digests for checkout / pnpm / setup-node.
- Not verified until the PR CI run: wall-clock vs previous ~serial job; Playwright still green against preview.

## Leftovers

- Optional Playwright browser cache.
- Optional composite/reusable workflow for the repeated setup steps.
- `deploy-pages.yml` stays sequential (manual publish path; not on the PR critical path).
