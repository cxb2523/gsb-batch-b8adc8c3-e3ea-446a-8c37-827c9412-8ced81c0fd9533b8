# 2026-12-01 — GitHub as icon only on title UI

## Context

After making `github.com/chaxus/cordon` visible on the title chrome, the owner asked not to show the address —
an icon that opens the repo is enough.

## Thinking and evaluation

| Option                        | Verdict  | Why                                           |
| ----------------------------- | -------- | --------------------------------------------- |
| Octocat SVG icon + aria-label | Chosen   | Recognizable; no URL chrome noise             |
| Text “GitHub”                 | Rejected | Still reads as a label strip; icon is quieter |
| Remove title GitHub entirely  | Rejected | Source should stay one click away             |

## Approach

- `hud/index.ts`: shared `GITHUB_ICON_LINK` for topbar + title/pause source rows.
- `game.css`: icon button styles (no underline URL treatment).
- README Source badge label shortened to `GitHub` (link target unchanged).

## Problems and fixes

- A bulk replace briefly rewrote the constant as `` `${GITHUB_ICON_LINK}` ``; restored the SVG literal.

## Verification

- `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check`.
- Not verified: visual screenshot on a WebGPU-capable display in this VM.

## Leftovers

- Live site still needs manual `deploy-pages` after merge.
