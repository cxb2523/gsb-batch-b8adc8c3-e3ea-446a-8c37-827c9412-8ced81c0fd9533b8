# 2026-12-01 — README intro: drop stack pitch

## Context

Locale README openings led with “hand-written WebGPU / no game engine / no Three.js at runtime”. That reads as stack
marketing; the useful product claim is free browser FPS with no asset downloads (procedural world/audio).

## Thinking and evaluation

| Option                                                    | Verdict  | Why                                                       |
| --------------------------------------------------------- | -------- | --------------------------------------------------------- |
| Drop the three stack boasts from all eight README intros  | Chosen   | Matches owner request; keeps procedural/no-download pitch |
| Also remove WebGPU from the Play browser requirement line | Rejected | Still a hard play requirement for visitors                |
| Strip WebGPU mentions from What’s in it / project tree    | Rejected | Those sections describe the repo layout for contributors  |

## Approach

- Rewrote the bold intro paragraph in `README.md` and `README.{zh-CN,ja,es,pt,ko,de,fa}.md` to: free browser FPS + no
  texture/model/audio downloads + generated in-browser.
- Same trim on the opening blurb in `public/llms.txt` (keep the WebGPU play requirement on the next line).

## Problems and fixes

- None.

## Verification

- Grep: no “hand-written WebGPU”, “No game engine”, “no Three.js”, or Chinese equivalents in `README*.md` intros.
- `pnpm fmt:check` on the markdown (this change).

## Leftovers

- `src/engine/README.md` and AGENTS still describe the WebGPU/no-three architecture for contributors (unchanged).
