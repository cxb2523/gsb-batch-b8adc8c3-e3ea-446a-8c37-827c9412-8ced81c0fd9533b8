# Project Overview
<!-- Last updated: 2026-12-12 (M5: three modes + unified cooldown + multiplayer replay) -->
<!-- DYNAMIC FILE — updated automatically by AI agents every session as applicable -->

## Purpose
A single-file, browser-based endless runner game ("Spike Sprint") for casual play. The main character auto-runs right, jumps over/on enemies, avoids pits, and must clear stationary pipes before a chasing spiked barrel catches up. Built with zero external art assets to eliminate IP/licensing risk.

## The Three Play Modes (M5, 2026-12-12)
1. **Classic Escape (`villain`)** — the original solo runner: the world auto-spawns enemies/pits/bushes; Space/tap jumps; no player-placed traps.
2. **Hero Defense (`hero`, difficulties easy/normal/hard/insane)** — the player deploys Pit/Bush/Purple-Hero traps with keys `1`/`2`/`3` or the on-screen buttons against an embedded DQN RL runner; Havoc is the lower-is-better score.
3. **Two-Player Same-Screen Versus (`multiplayer`)** — P1 runs with Space/tap (`allowHumanJump`, no RL bot); P2 deploys the same three traps on the shared screen. Fixed **120 s / 7,200-tick** round; the round ends by `timeout` adjudication (or earlier if the runner dies to a trap/barrel); RESTART starts a clean round with zero residual cooldown.

All trap modes share one frame-exact integer-tick cooldown contract in `src/sim/core.js` (remaining/total/ready always synchronized; zero frame immediately placeable; atomic same-tick double-press guard). Replays (`src/sim/replay.js`) support `villain`/`hero`/`multiplayer` and causes `pit`/`enemy`/`barrel`/`timeout`/`cap` with bit-exact lockstep playback.

## Stack & Key Dependencies
- Vanilla JavaScript (ES6+), no frameworks, no npm dependencies at runtime
- HTML5 Canvas 2D API for all rendering
- **Source layout (post-M3 dedup):** `src/template.html` is the UI/canvas shell with placeholders; `src/sim/core.js` is the pure deterministic fixed-timestep sim (also `require`-able in Node tests); `src/sim/replay.js` is the binary-event recorder/decoder/verifier; `src/storage/replays.js` is IndexedDB + memory-fallback replay storage; `src/bridge/contract.js` is the optional host-bridge contract. `node scripts/build.js` inlines all four into the self-contained `index.html` (byte-reproducible; no build toolchain beyond Node).
- No backend; runs entirely client-side in the browser

## Architecture Overview
- Built `index.html` contains one `<canvas>` and a `requestAnimationFrame` render loop with a fixed 60 Hz accumulator (clamped to 6 steps/frame); simulation advances only through the pure `SpikeSprintSim` module, which is also driven headlessly by the Node test suites and the replay engine
- Game state machine (UI layer): `start` → `playing` → `paused`/`over`; replay uses a separate `isReplaying` lock with no leaderboard mutation
- Physics: gravity-based jump with variable height via hold-duration sampling (short tap vs. long hold)
- Obstacle spawner randomly generates enemies, pits, and pipes at scaling intervals
- Difficulty scaling: speed multiplier ramps 1x→2x (0–5 min), 2x→3x (5–10 min), holds at 3x after 10 min; score accrual rate scales with speed
- All visuals (player, enemy, barrel, pipe) are procedurally drawn shapes — no image/sprite assets

## Important Directories
| Directory | Purpose |
|-----------|---------|
| `index.html` | **Built artifact** — the entire game (HTML + CSS + inlined JS), open directly in a browser; regenerate with `node scripts/build.js` after editing `src/` |
| `src/template.html` | UI shell: screens, HUD, canvas rendering, input, loop, replay playback |
| `src/sim/core.js` | Pure deterministic simulation: modes, cooldown state machine, physics, collisions, RL bot |
| `src/sim/replay.js` | Replay event codec, recorder, decoder/integrity hash, lockstep verifier |
| `src/storage/replays.js` | IndexedDB replay store with in-memory fallback and GC |
| `src/bridge/contract.js` | Optional external host bridge (`SPIKE_SPRINT_BRIDGE`) payload contract |
| `scripts/build.js` | Zero-dependency inliner (`src/` → `index.html`) |
| `tests/run_m*.js` | Zero-dependency Node suites (M3 sim parity, M4 replay/storage, M5 cooldown/versus/replay); legacy M1/M2 VM suites predate the modular refactor |
| `docs/`   | Documentation and AI memory (`docs/ai/`, screenshots) |
| `.github/`, `.claude/`, `.agents/`, `gemini/` | Cross-tool AI instructions inherited from golden-template |

## Domain Terminology
- **Barrel chaser**: spiked barrel visible at ~1/3 size on far-left edge; surges toward player only if stuck on a bush; game ends the instant its leading edge touches the player (not on full crossing)
- **Stuck state**: player collides with a bush and cannot proceed until jumping away
- **Speed multiplier**: global scalar applied to world scroll speed and score accrual rate
- **Session high score**: highest score reached across all restarts within the current page load; not persisted after refresh (no localStorage/backend)

## Major Integration Boundaries
None — fully self-contained client-side game with no external APIs, databases, or services.
