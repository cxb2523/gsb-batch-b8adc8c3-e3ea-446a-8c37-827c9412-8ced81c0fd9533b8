# CI: format changelog markdown that broke `fmt:check`

## Context

`main` CI kept failing. The latest green-path run (`aca28bd`, PR #36) actually executed and died on `pnpm fmt:check` for `AGENTS.md` and two changelog markdown files. Many earlier red Xs on the commits page never started jobs — GitHub Actions annotation: account payments / spending limit.

## Thinking and evaluation

| Option                            | Verdict  | Why                                       |
| --------------------------------- | -------- | ----------------------------------------- |
| Exclude `changelogs/` from oxfmt  | Rejected | CI and local should share one format gate |
| Run `pnpm fmt` on the three files | Chosen   | Restores `fmt:check`; pure formatting     |

## Approach

- `pnpm fmt` on `AGENTS.md`, `changelogs/README.md`, `changelogs/2026-12-01-changelogs-exhaustive-no-secrets.md` (markdown emphasis / table padding)

## Problems and fixes

- None beyond the format drift introduced with the exhaustive-changelog docs PR

## Verification

- `pnpm fmt:check` passes locally

## Leftovers

- Owner: confirm GitHub Actions billing / spending limit if older “job not started” failures recur
