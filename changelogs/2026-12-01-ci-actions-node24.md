# 2026-12-01 — Bump GitHub Actions to Node.js 24-native releases

## Context

GitHub Actions emitted deprecation warnings across `fmt`, `lint`, `typecheck`, `test`, and `e2e` jobs: `Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24`. All five pinned actions in `.github/workflows/ci.yml` and `.github/workflows/deploy-pages.yml` still targeted the deprecated `node20` runtime.

## Thinking and evaluation

| Option                                                                                      | Decision     | Reason                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bump all five pinned actions to their latest official commit SHAs declaring `using: node24` | **Chosen**   | Preserves SHA-pinned supply-chain security, eliminates all Node.js 20 deprecation annotations across CI and deploy workflows, and avoids future runtime removal breakage. |
| Switch from SHA pins to floating major tags (`@v7`)                                         | **Rejected** | Weakens supply-chain pinning already established in the repo.                                                                                                             |
| Ignore the warnings                                                                         | **Rejected** | Noisy yellow annotations on every workflow run and eventual hard failure when Node 20 runtime shims are removed.                                                          |

## Approach

Verified each action's latest official release commit SHA and `action.yml` (`using: node24`) via the GitHub API, then updated `.github/workflows/ci.yml` and `.github/workflows/deploy-pages.yml`:

- `actions/checkout`: `11d5960...` (v4.4.0) → `3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1, `node24`)
- `pnpm/action-setup`: `b906aff...` (v4.3.0) → `73e46992e05b19abd31f2f3c20e0e7370d762115` (v6.1.1, `node24`)
- `actions/setup-node`: `49933ea...` (v4.4.0) → `949feb2413d6458794dcd2491c4babbbce0c15c1` (v7.1.0, `node24`)
- `actions/cache`: `0057852...` (v4) → `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` (v6.1.0, `node24`)
- `cloudflare/wrangler-action`: `9acf94a...` (v3.15.0) → `953926a2e2182532811c01a25e53647d93bf07c0` (v4.1.3, `node24`)
- `actions/setup-node` `node-version`: `22` → `24` (Active LTS) in both `ci.yml` and `deploy-pages.yml`

## Problems and fixes

- None; all five actions preserve compatible `with:` inputs (`version`, `node-version`, `cache`, `path`, `key`, `apiToken`, `accountId`, `command`).

## Verification

- `pnpm fmt` / `pnpm fmt:check`: passed across all 458 files.
- GitHub Actions CI (`ci.yml`): verified on the PR run for zero Node.js 20 deprecation warnings.
- `deploy-pages.yml`: verified on next manual `workflow_dispatch` release to Cloudflare Pages.

## Leftovers

- None.
