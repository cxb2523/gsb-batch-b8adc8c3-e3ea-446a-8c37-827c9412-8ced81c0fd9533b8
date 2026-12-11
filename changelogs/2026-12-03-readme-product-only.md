# 2026-12-03 — README product-only rewrite

## Context

GitHub READMEs still mixed player pitch with renderer notes, project layout, `pnpm` commands, debug query params, and
doc links. Readers landing from search or the play badge hit engineering first. Prior trim (`2026-12-01` stack-pitch
drop) left those sections intact.

## Thinking and evaluation

| Option                                                                                   | Decision | Why                                                           |
| ---------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------- |
| Keep a short “for contributors” block with `AGENTS.md` / `pnpm`                          | Rejected | User asked for zero technical explanation in the README       |
| Move contributor docs only; leave “generated in browser / WebGPU / PWA”                  | Rejected | Those are still implementation, not product facts             |
| Eight-locale product READMEs: play link, missions, weapons, controls, languages, license | Chosen   | Matches site FAQ product facts; agents still have `AGENTS.md` |

## Approach

- Rewrote `README.md` and `README.{zh-CN,ja,es,pt,ko,de,fa}.md` to the same product outline.
- Dropped: WebGPU / PWA / Service Worker, renderer and viewmodel bullets, project layout, development commands, debug
  URL params, architecture doc links, cookie/`ran-locale` mechanics, code paths (`core/prelude.ts`).
- Weapons named as in-game: TR-4, VX-9, M87, P12, KR-338 (no AK/MP5-pattern wording).
- Controls and Settings kept as player-facing product facts.

## Problems and fixes

None in this pass — markdown-only.

## Verification

- Spot-checked English and zh-CN for remaining tech tokens (`WebGPU`, `pnpm`, `src/engine`, `Service Worker`,
  `procedural`): none in the new bodies.
- Did not re-run site e2e or deploy; README is not in the production bundle.

## Leftovers

- `public/llms.txt` / `llms-full.txt` / `index.html` FAQ still mention procedural assets and WebGPU; out of scope unless
  product copy should match the README tone there too.
- Contributor onboarding remains solely in `AGENTS.md` / `docs/` — no README pointer by design.
