# Claude Code — Project Memory
<!-- DYNAMIC FILE — updated automatically by Claude as durable lessons emerge -->
<!-- Last updated: 2026-12-12 (M5: three modes, unified cooldown, Versus replay) -->

## Session Start (Mandatory)
Before planning or coding in any session:
1. Read `docs/ai/project-overview.md`
2. Read `docs/ai/engineering-rules.md`
3. Read `docs/ai/mistakes.md` — summarize relevant recent mistakes
4. Read `docs/ai/decision-log.md` — summarize relevant recent decisions
5. Read relevant `.claude/rules/*.md` for the area being changed
6. State assumptions, open risks, and relevant rules before any action

## Project Context
<!-- Summarized from docs/ai/project-overview.md — keep in sync -->
- **Purpose**: Spike Sprint — a browser-based, canvas 2D parkour game with three modes (Classic Escape / Hero trap-defense with 4 difficulties + embedded DQN bot / two-player same-screen Versus with a 120 s timeout round)
- **Stack**: Vanilla JavaScript (ES6+), HTML5 Canvas 2D API, no runtime dependencies
- **Architecture**: Canonical sources under `src/` (`template.html` shell + `sim/core.js` pure fixed-timestep sim + `sim/replay.js` + `storage/replays.js` + `bridge/contract.js`); `node scripts/build.js` inlines them into the self-contained `index.html` (byte-reproducible). The rAF loop uses a 60 Hz fixed accumulator; the same pure sim drives Node tests and deterministic replays
- **Key directories**: `src/` (edit here, then rebuild), `index.html` (built artifact + what browsers/Playwright load), `tests/run_m*.js` (zero-dep Node suites; M3/M4/M5 are current), `docs/ai/` (project memory)
- **Commands**: `node scripts/build.js`; run suites with `node tests/run_m5_s1_cooldown_versus_replay.js`, `node tests/run_m3_s1_pure_sim.js`, `node tests/run_m4_s1_replay_engine.js`, `node tests/run_m4_s2_replay_ui_storage.js`, `node tests/run_v2_6_regressions.js` (Node at `C:\Program Files\nodejs`; add to PATH in Git Bash). No lint/typecheck tooling; CI runs a Playwright smoke test

## Core Rules
- Smallest sensible modular unit per responsibility
- Zero hard-coding — all behavior configurable
- Documentation mandatory and timestamped
- Granular commits: what + why
- Verify: lint → typecheck → test → build
- See `.claude/rules/` for detailed scoped rules

## Dynamic Update Requirement
Proactively update these files every session without waiting for user prompts:
- `docs/ai/mistakes.md` — on any mistake
- `docs/ai/decision-log.md` — on any durable decision
- `docs/ai/change-trace.md` — after each sub-step
- `CLAUDE.md` — when repo-wide rules change
- `.claude/rules/*.md` — when scoped rules change

## Canonical Source
All rules originate in `docs/ai/`. If this file conflicts with `docs/ai/`, the shared docs win.
