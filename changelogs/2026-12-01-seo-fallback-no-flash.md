# 2026-12-01 — Eliminate pre-boot text flash on semantic `#shell` fallback

## Context

PR #51 added a semantic `<main>` overview inside `<div id="shell">` in `index.html` so non-JS search engines and AI crawlers receive rich first-wave HTML. Because `<script type="module" src="/src/main.ts">` loads asynchronously, browsers painted the unstyled `<main>` text on a white background for ~100–300 ms before `mountShell()` replaced `#shell` with the dark loading screen.

## Thinking and evaluation

| Option                                                                                                             | Decision     | Reason                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inline critical `<style>` setting `html, body { background: #0a0a0b; }` and `.sr-only` on `<main class="sr-only">` | **Chosen**   | Eliminates both the white flash and the pre-boot text flash for players while keeping the semantic `<main>` 100% accessible to search crawlers, AI fetchers, and screen readers (unlike `display: none`). Already permitted by CSP `style-src 'self' 'unsafe-inline'`. |
| Use `display: none` or `hidden` on `<main>`                                                                        | **Rejected** | Some crawlers downweight or ignore `display: none` content, and screen readers skip it.                                                                                                                                                                                |
| Remove the `<main>` fallback from `index.html`                                                                     | **Rejected** | Loses first-wave HTML readability for non-JS crawlers and AI retrieval bots.                                                                                                                                                                                           |

## Approach

- **`index.html`**: Added a minimal inline `<style>` in `<head>` defining `html, body { margin: 0; background: #0a0a0b; color: #d4d4d8; }` and `.sr-only`, and applied `class="sr-only"` to `<main>` inside `<div id="shell">`.
- **`src/seo-geo.test.ts`**: Updated the `#shell` fallback guard to assert `<main class="sr-only">`, `.sr-only`, and `background: #0a0a0b` so pre-boot flashes cannot regress.

## Problems and fixes

- None.

## Verification

- `pnpm fmt` / `pnpm fmt:check`: passed.
- `pnpm typecheck`: passed (0 errors).
- `pnpm lint`: passed (0 warnings, 0 errors).
- `pnpm build`: passed (zero circular chunk warnings).
- `pnpm test`: 97/97 test files, 562/562 tests passed.

## Leftovers

- Deploy `main` via `pnpm deploy` (or `deploy-pages` once GitHub Secrets are configured) to push the fix live to `https://cordon.chaxus.com/`.
