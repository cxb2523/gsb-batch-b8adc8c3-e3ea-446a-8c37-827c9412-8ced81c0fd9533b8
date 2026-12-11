# 2026-12-01 — Harden SEO, GEO, and agent-discovery metadata

## Context

Cordon already shipped baseline `VideoGame`/`SoftwareSourceCode`/`FAQPage` JSON-LD, `robots.txt`, `sitemap.xml`, and a concise `public/llms.txt`. However, `index.html` had an almost empty `<body>` (`<div id="shell"></div>` + 3-line `<noscript>`), no `/llms-full.txt` or machine-readable `/meta.json` manifest, no HTTP `Link` discovery headers or CORS headers on agent docs, no `og:locale:alternate` tags, and no automated test preventing structured-data drift against the actual level/weapon/locale registries.

## Thinking and evaluation

| Option                                                                                                                                                                                                                                                              | Decision     | Reason                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Populate `<div id="shell">` with semantic `<main>` fallback (replaced immediately by `mountShell()` via `shell.replaceChildren(...)`), add `llms-full.txt`, `meta.json`, HTTP `Link`/CORS headers, enriched JSON-LD, updated `AGENTS.md`, and `src/seo-geo.test.ts` | **Chosen**   | Zero visual or runtime impact (replaced on boot before first frame), dramatically improves first-wave HTML readability for search engines and non-JS AI fetchers, and enforces parity with `LEVEL_DEFS`, `WEAPON_CATALOG`, and `APP_LOCALES` in CI. |
| Generate 8 separate static locale HTML landing routes (`/zh-cn/`, `/ja/`, etc.)                                                                                                                                                                                     | **Deferred** | Requires routing/canonical coordination on Cloudflare Pages and duplicate HTML maintenance; `og:locale:alternate` + `inLanguage` + `?lang=` covers immediate discovery cleanly without route sprawl.                                                |
| Rely solely on JS-rendered DOM + existing 3 KB `llms.txt`                                                                                                                                                                                                           | **Rejected** | Non-JS fetchers and LLM retrieval bots miss mission/weapon/control facts in initial HTML and increasingly look for `/llms-full.txt`, `Link` headers, and structured JSON manifests.                                                                 |

## Approach

- **`index.html`**:
  - Added `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />` and `og:locale:alternate` for all 7 non-English locales.
  - Added `<link rel="alternate">` tags for `/llms-full.txt` (`text/plain`) and `/meta.json` (`application/json`).
  - Expanded JSON-LD `@graph` with a `WebSite` entity, enriched `VideoGame` fields (`numberOfPlayers`, `keywords`, `screenshot`, `softwareRequirements`, `dateModified`), and expanded `FAQPage` to 7 citation-ready Q&As.
  - Added semantic `<main>` overview inside `<div id="shell">` (three missions, five weapons, controls/requirements, source & agent links), which `src/main.ts`'s `mountShell()` replaces via `shell.replaceChildren(...)` on boot.
- **`public/llms.txt`** & **`public/llms-full.txt`**:
  - Linked `/llms-full.txt` and `/meta.json` from `llms.txt` and documented URL parameters (`?level=`, `?lang=`, `?q=`).
  - Added `public/llms-full.txt` with structured mission guide, 5-weapon table, controls, URL parameters, runtime testing/agent hooks (`window.__stats()`, `window.__G`, `data-act` selectors), architecture summary, and FAQ.
- **`public/meta.json`**: Added machine-readable JSON manifest exposing locales, levels, weapons, runtime capabilities, query parameters, and discovery links.
- **`public/_headers`**: Added `Link` discovery headers on `/` and `/index.html`, plus explicit `Content-Type` (`charset=utf-8`), `Cache-Control`, and `Access-Control-Allow-Origin: *` on `/llms.txt`, `/llms-full.txt`, and `/meta.json`.
- **`public/robots.txt`**, **`public/sitemap.xml`**, **`public/manifest.webmanifest`**: Explicitly welcomed major AI search/research crawlers (`OAI-SearchBot`, `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`), added `<lastmod>2026-12-01</lastmod>` to `sitemap.xml`, and aligned `manifest.webmanifest` copy + added `lang` and `screenshots`.
- **`AGENTS.md`**: Updated the `## Layout` section with the current module map for the newly split `math/`, `hud/`, `weapon/`, `audio/`, and `game/` directories and `public/` discovery docs.
- **`src/seo-geo.test.ts`**: Added Vitest parity guards validating JSON-LD syntax/entities, `#shell` semantic fallback, `meta.json` exact parity against `APP_LOCALES` / `listLevelIds()` / `WEAPON_CATALOG`, `llms-full.txt` coverage, `robots.txt`, `sitemap.xml`, `_headers`, and `manifest.webmanifest`.

## Problems and fixes

- Verified `src/main.ts` line 53 uses `shell.replaceChildren(root.build())`, confirming the static semantic `<main>` inside `#shell` is atomically replaced on boot without leaving duplicate DOM nodes or affecting `#boot`/`#ui`/`#view` selectors.

## Verification

- `pnpm fmt` / `pnpm fmt:check`: all files formatted cleanly.
- `pnpm typecheck`: passed with 0 errors.
- `pnpm lint`: 0 warnings, 0 errors.
- `pnpm build`: passed with zero circular chunk warnings (`dist/llms-full.txt` and `dist/meta.json` emitted automatically from `public/`).
- `pnpm test`: 97/97 test files, 562/562 tests passed (including 3 new tests in `src/seo-geo.test.ts`).
- Not run: Playwright e2e (covered by CI).

## Leftovers

- Optional future step: add static localized landing pages (`/zh-cn/`, `/ja/`, etc.) with `hreflang` if non-English organic search demand grows in GA4.
