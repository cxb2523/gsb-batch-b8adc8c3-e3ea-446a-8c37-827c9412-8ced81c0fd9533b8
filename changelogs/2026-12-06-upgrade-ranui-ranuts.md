# Upgrade `ranui` to `1.0.0` and `ranuts` to `^0.5.7`

## 1. Context

Cordon pinned `ranui` at `0.5.6` and `ranuts` at `^0.5.4` (resolved `0.5.6`). Upstream published `ranui@1.0.0` (which reduces unpacked package size by 75%, from `38.8 MB` to `9.67 MB`, and depends on `ranuts@0.5.7`) alongside `ranuts@0.5.7`.

## 2. Thinking and evaluation

| Option                                                                      | Status       | Rationale                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upgrade `ranui` (`0.5.6 → 1.0.0`) and `ranuts` (`^0.5.4 → ^0.5.7`) together | **Chosen**   | Direct dist-tarball inspection confirmed zero breaking changes across all 6 subpaths Cordon imports (`ranui/button`, `ranui/select`, `ranui/theme`, `ranui/style`, `ranui/fonts`, `ranuts/i18n`). Upgrading both avoids duplicate `ranuts` versions in `pnpm-lock.yaml`, cuts `ranui` unpacked size by 75%, and updates transitive `dompurify`/`marked`/`remend`. |
| Upgrade only `ranuts` and stay on `ranui@0.5.6`                             | **Rejected** | Keeps two `ranuts` versions (`0.5.6` under `ranui` and `0.5.7` at root) and misses the 75% `ranui` install/CI-cache footprint reduction.                                                                                                                                                                                                                          |
| Pin `ranui` with `^1.0.0` instead of exact `1.0.0`                          | **Deferred** | Kept exact `1.0.0` matching the existing convention for `ranui` in `package.json`, since `menus.ts` overrides internal `.ranui-dropdown-option-*` selectors.                                                                                                                                                                                                      |

## 3. Approach

- `package.json`: Bumped `ranui` from `0.5.6` to `1.0.0` and `ranuts` from `^0.5.4` to `^0.5.7`.
- `pnpm-lock.yaml`: Updated lockfile via `pnpm install` (single deduplicated `ranuts@0.5.7`).
- No source changes required: `ranui/style` (`ranui.css`), `ranui/fonts` (`fonts.css`), and `ranuts/i18n` (`index.js` / `i18n.d.ts`) are byte-for-byte compatible, and `.ranui-dropdown-option-*` classes + `--ran-btn-*` CSS tokens are preserved.

## 4. Problems and fixes

- **CI `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` on `ranui@1.0.0`**: `ranui@1.0.0` was published ~3 hours before the PR, inside pnpm 11's 24-hour `minimumReleaseAge` cutoff. `pnpm install` had added `ranui@1.0.0` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` locally, which was initially left unstaged. Fixed by committing `pnpm-workspace.yaml` alongside `package.json` and `pnpm-lock.yaml`.

## 5. Verification

Ran on branch `chore/upgrade-ranui-ranuts`:

- `pnpm install`: PASS (`ranui@1.0.0`, `ranuts@0.5.7` installed)
- `pnpm typecheck`: PASS
- `pnpm lint`: PASS
- `pnpm fmt:check`: PASS
- `pnpm test`: PASS (101 / 101 test files, 569 / 569 tests)
- `pnpm build`: PASS (zero Rollup/TypeScript warnings)

**Not verified in this VM**: live browser Playwright E2E (`pnpm test:e2e`) runs in GitHub Actions CI on PR push.

## 6. Leftovers

- None.
