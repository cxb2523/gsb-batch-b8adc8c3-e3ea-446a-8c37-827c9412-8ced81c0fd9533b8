# Change Trace
<!-- DYNAMIC FILE — updated by AI agents after each meaningful implementation sub-step -->
<!-- Newest entries first -->

### [2026-12-12] — M5: Unified trap cooldown + Versus mode wiring + multiplayer replay (task 82370, A1–A6)
- **What Changed**:
  - `src/sim/core.js`: added integer-tick cooldown helpers (`computeTrapCooldownTicks`, `chargeTrapCooldown`, `advanceTrapCooldown`, `trapCooldownReady`) and `MP_TRAP_COOLDOWN_SCALE`/`TRAP_KINDS` exports; `triggerHeroSpawn` is now an atomic ready-check + charge; the step decrement is exact integer ticks with the ready event on the zero frame; `createSim` exposes `canPlaceTrap()`/`getCooldownState()`; `resolveModeConfig` applies Hero diff scaling only to `hero` and gives `multiplayer` explicit scale/labels. Numeric Hero/Villain behavior preserved (M3 parity 5/5, M4-S1 1,000 runs identical).
  - `src/sim/replay.js`: accepts `multiplayer` mode and `timeout` cause in decode validation; lockstep recording/playback unchanged and now proven for a 7,200-tick MP match (96 mixed traps, 288 events, bit-exact snapshot).
  - `src/template.html`: added the third start-screen card (`#playMultiplayerBtn`) and `VERSUS · 2P` score tab + `multiplayer` bucket/session best; `startGame` uses the shared resolver; tick-derived `ROUND MM:SS` countdown; trap key mapping accepts `Digit*`/Numpad; cooldown UI re-syncs after every attempt and every rAF frame; Hero/Versus replays show the read-only cooldown bar; replay step syncs the bar per tick.
  - Restored missing `src/bridge/contract.js` (recovered verbatim from the inlined copy in `index.html`); `node scripts/build.js` is byte-reproducible and rebuilt `index.html` (158,857 bytes).
  - Added `tests/run_m5_s1_cooldown_versus_replay.js` (10/10 pass): A1–A6 coverage incl. zero-frame/double-press, exact 7200 timeout, active-CD RESTART reset, MP replay ×3 in built VM, 50× replay heap growth (0.2 MB), per-quarter step-cost ratio < 1.1.
  - Verified in real Chromium 1248 via CDP: zero console/page errors; three modes render; real Digit1/2/3 drives the live CD bar/ARIA/flash and zero-frame spawn; natural `ROUND OVER`/pit end screen with RESTART/CHANGE MODE/SCORES.
- **Why**: The task reported CD bar/availability desync, a one-frame readiness lag, and double-charge on same-tick presses across Hero/Versus, plus missing Versus UI/replay/timeout/restart semantics and replay resource-stability guarantees.
- **Affected Areas**: `src/sim/core.js`, `src/sim/replay.js`, `src/template.html`, `src/bridge/contract.js` (restored), `index.html` (rebuilt), `tests/run_m5_s1_cooldown_versus_replay.js` (new), `docs/ai/*`, `CHANGELOG.md`.
- **Related Commit**: Uncommitted working tree on branch `run-A` (baseline `2e6f264`).
- **Risks / Follow-ups**: Legacy M1/M2 VM suites still reference the pre-dedup globals (`update`, `spawnPit`, …) and remain red at the unchanged baseline counts; they are superseded by M3/M4/M5 suites. CI's inline Playwright smoke still clicks the removed `#startBtn` (pre-existing); consider updating it to `#playVillainBtn` + M5 checks.

## Entry Template
### 2026-11-24 — v2.0 Release (Steps 1–4 Completed)
- Implemented `BASE_MODE`/`MODES` registry, atomic spawners, story hook, opt-in lore card, and reversible responsive zoom floor (Step 1).
- Implemented Hero mode 3 inline-SVG buttons (Pit, Bush, Purple Hero), shared deterministic cooldown with refill-wipe animation and tweakable `cooldownScale: 0.75`, Havoc / Min Havoc HUD, and `VILLAGE SAVED!` end screen (Step 2).
- Embedded trained `[21, 64, 64, 5]` DQN RL bot (`RL_WEIGHTS_B64`) with step-level `no-op` key-release fix (Step 3).
- Verified 24/24 automated tests (10 legacy non-regression + 14 Hero/RL/cooldown checks) and synced repo + Drive documentation (Step 4).

```
### [TIMESTAMP] — <Change Title>
- **What Changed**: 
- **Why**: 
- **Affected Areas**: 
- **Related Commit**: 
- **Risks / Follow-ups**: 
```

---

### [2026-07-08 02:50 IST] — Full repo audit: fixed CI and documentation drift
- **What Changed**: Replaced stub `.github/workflows/ci.yml` with a working Playwright smoke test; filled in TODO/TIMESTAMP placeholders in `.github/copilot-instructions.md` and `docs/ai/engineering-rules.md`; backfilled `docs/ai/decision-log.md` with 4 real decisions already referenced by `architecture.md`; backfilled `docs/ai/mistakes.md` with the CI failure and doc-drift findings; rewrote `docs/ai/testing-strategy.md` to describe the actual Playwright approach instead of a generic TODO stub.
- **Why**: User requested a full audit for discrepancies/misrepresentations across the repo (title, docs, everything) and asked for all CI errors to be fixed. Found and corrected 5 distinct sync/drift issues.
- **Affected Areas**: `.github/workflows/ci.yml`, `.github/copilot-instructions.md`, `docs/ai/engineering-rules.md`, `docs/ai/decision-log.md`, `docs/ai/mistakes.md`, `docs/ai/testing-strategy.md`
- **Related Commit**: See commit history on `main` around 2026-07-08 02:50 IST
- **Risks / Follow-ups**: Should verify the new CI workflow produces a green run on the next push; consider extending the Playwright smoke test to cover bush/pit/barrel collision scenarios in future CI runs, not just start/score/jump.
