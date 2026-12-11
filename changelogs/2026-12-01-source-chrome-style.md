# 2026-12-01 — Source links in title chrome style

## Context

GitHub entry went through icon → “too loud” → “match the page” → clarified **not** “make it quiet”. The title already
had a mono telemetry pattern (`WEBGPU / LIVE FEED`); source should speak that language.

## Thinking and evaluation

| Option                                                            | Verdict  | Why                                               |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------- |
| Octocat badge in the topbar                                       | Rejected | Off-brand product sticker                         |
| Dim footnote links                                                | Rejected | Owner said not 低调                               |
| Mono `GITHUB / chaxus/cordon / chaxus.com` like telemetry         | Chosen   | Same type, sep, letter-spacing as existing chrome |
| Also on pause / dead / debrief / settings / controls / challenges | Chosen   | Earlier ask to surface source elsewhere           |

## Approach

- `SOURCE_LINKS` / `SOURCE_ROW` in `hud/index.ts`.
- Topbar `.m-telemetry` restored (desktop) with those links.
- `.m-source` restyled to match `.m-telemetry` / `.m-eyebrow` (mono, uppercase, `/` seps); icon CSS removed.
- Challenges pane appends `SOURCE_ROW` after `renderChallenges` rewrite.

## Problems and fixes

- Putting `SOURCE_ROW` inside the empty challenges pane was wiped by `innerHTML = …`; now appended in `renderChallenges`.

## Verification

- `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check`.
- Visual: topbar reads like former telemetry; no octocat chip.

## Leftovers

- Manual deploy for live site.
