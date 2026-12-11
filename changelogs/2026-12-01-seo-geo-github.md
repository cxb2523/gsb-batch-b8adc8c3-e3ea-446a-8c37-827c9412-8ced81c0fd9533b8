# 2026-12-01 — SEO/GEO pass + clearer GitHub

## Context

Ask: assess whether cordon.chaxus.com SEO/GEO is tip-tier, and make the GitHub address more obvious. Prior work
([2026-11-29-seo-pwa-source.md](2026-11-29-seo-pwa-source.md)) already added OG, JSON-LD, robots, sitemap, llms.txt,
and a dim title/pause source row.

## Thinking and evaluation

| Option                                               | Verdict  | Why                                                                  |
| ---------------------------------------------------- | -------- | -------------------------------------------------------------------- |
| Claim tip-tier without changes                       | Rejected | Fundamentals good; GitHub visibility + FAQ/sameAs still short of tip |
| Title topbar shows full github.com/chaxus/cordon URL | Chosen   | Always-on chrome; readable URL beats “GitHub · …”                    |
| Secondary menu button for Source                     | Rejected | Competes with Deploy / Daily; topbar + stronger source row enough    |
| Multi-URL hreflang landings                          | Deferred | SPA single URL; big product change                                   |
| FAQPage JSON-LD + llms FAQ                           | Chosen   | Cheap GEO lift for answer engines                                    |

## Approach

- `index.html`: product-facing title/description (no stack pitch); `og:locale`; `twitter:image:alt`; VideoGame
  `sameAs` → repo; SoftwareSourceCode `@id`/`url`; FAQPage; noscript shows full GitHub URL.
- Title HUD: replace desktop-only “WEBGPU / LIVE FEED” with `github.com/chaxus/cordon`; show telemetry on all
  breakpoints; bump `.m-source` contrast and use the same URL text on title + pause.
- README locales: Source badge next to Play; `public/llms.txt` FAQ section.

## Problems and fixes

- `.m-telemetry` was `display: none` under 780px — GitHub there would have stayed hidden on phones; forced flex and
  shortened letter-spacing so the URL fits.

## Verification

- Manual: JSON-LD parses; GitHub string appears in title topbar + source row markup.
- `pnpm fmt:check` / lint / typecheck as available in this change.
- Not verified live: Search Console rich results, AI citation samples, Lighthouse SEO field run on production after
  deploy.

## Leftovers

- Deploy still manual (`deploy-pages`).
- Optional: Search Console property notes; measured citation tests after ship.
