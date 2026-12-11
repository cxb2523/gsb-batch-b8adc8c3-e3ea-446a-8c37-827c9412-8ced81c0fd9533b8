# Mistake Log
<!-- DYNAMIC FILE — updated immediately by AI agents when any mistake is identified -->
<!-- Newest entries first. Read this FIRST at the start of every session. -->

## Entry Template
```
### [TIMESTAMP] — <Short Title>
- **Summary**: What went wrong
- **Root Cause**: Why it happened
- **Affected Files/Modules**: 
- **Detection Method**: How it was found
- **Correction**: What was done to fix it
- **Prevention Rule**: Rule to avoid recurrence
```

---

### [2026-12-12] — M5 task exposed mode-config drift and a broken build in the evaluation snapshot
- **Summary**: The snapshot's `src/sim/core.js` already contained a `multiplayer` mode (120 s/7,200-tick cap, `timeout` cause) and the built `index.html` inlined a `src/bridge/contract.js` that was missing from the source tree, so `node scripts/build.js` crashed with `ENOENT src/bridge/contract.js`. The start screen had no Versus entry; `src/sim/replay.js` rejected `multiplayer`/`timeout`; and the template built its UI `activeMode` with a duplicated config path that diverged from the sim resolver (Versus effectively used Hero-Hard `0.75` in the sim but BASE `1.0` + Hero labels in the UI). The cooldown decrement used float arithmetic (`remaining - dt*60`) though it was exactly integer-equivalent at 60 Hz — fragile to any timestep change and the likely source of "one frame late" edge confusion.
- **Root Cause**: The public snapshot was synced from the private repo's public-safe mirror per `docs/BRANCHES.md`, which excludes `src/bridge/` and `tests/run_m5_*`; the built artifact was carried over while the excluded source was not. The M5 feature had been scaffolded in the shared core but never wired into the UI/replay/codegen path, and two config-resolution paths (template vs `resolveModeConfig`) had grown apart.
- **Affected Files/Modules**: `src/sim/core.js`, `src/sim/replay.js`, `src/template.html`, `src/bridge/contract.js` (restored), `scripts/build.js` (verified), `index.html` (rebuilt), `tests/run_m5_s1_cooldown_versus_replay.js` (new).
- **Detection Method**: Baseline run of all `tests/run_*.js` (M3/M4/v2.6 green; legacy M1/M2 red on stale globals); `node scripts/build.js` ENOENT; static cross-check of `MODES.multiplayer` vs the template's `startGame` config; the task package's acceptance checklist A1–A6.
- **Correction**: Unified the cooldown onto integer-tick helpers with an atomic check-and-charge and a ready event on the zero frame; made `resolveModeConfig` mode-explicit and routed the template through it; added the Versus card/tab/bucket/HUD countdown/restart flow; extended replay validation to multiplayer/timeout; restored the bridge source verbatim from the inlined build and confirmed byte-identical rebuild; added 10 M5 Node checks and a real-Chromium CDP verification.
- **Prevention Rule**: After touching any `src/` module, always run `node scripts/build.js` and the M3/M4/M5 Node suites; keep every UI mode config sourced from `SpikeSprintSim.resolveModeConfig` (never duplicate the `BASE_MODE`/`MODES` spread in the template); when a built artifact references an inlined module whose source is absent, recover it from the artifact and prove the rebuild is byte-reproducible before editing.

### [2026-07-08 02:50 IST] — CI failing on every push since repo creation
- **Summary**: All 20+ CI runs failed from the moment the repo was created from golden-template.
- **Root Cause**: `.github/workflows/ci.yml` inherited from golden-template as a generic stub (every step is `echo "TODO..."`), written for a project with a real build/lint/test/typecheck pipeline. This is a static, dependency-free HTML/JS project with none of that tooling, so the stub steps were never replaced per the template's own "After Creating from Template" setup checklist.
- **Affected Files/Modules**: `.github/workflows/ci.yml`
- **Detection Method**: Checked GitHub Actions run history via API; all runs showed `conclusion: failure`.
- **Correction**: Replaced the stub workflow with a real Playwright-based smoke test (checks start screen render, console/page errors, score increment, jump input) suited to a static HTML/JS game.
- **Prevention Rule**: When bootstrapping a new repo from golden-template, immediately customize `.github/workflows/ci.yml` for the actual stack in the same session — do not leave TODO stubs live on `main`, since they will fail on every push and create alert noise.

### [2026-07-08 02:50 IST] — docs/ai/ files left with unfilled template placeholders after repo bootstrap
- **Summary**: `.github/copilot-instructions.md` retained `TODO` placeholders in its Project Context section (Purpose/Stack/Architecture/Key directories) and a literal `<!-- Last updated: TIMESTAMP -->` comment, while `CLAUDE.md`, `gemini/GEMINI.md`, and `AGENTS.md` had already been correctly filled in — a direct violation of this repo's own `tool-sync-policy.md`, which requires all tool adapter files to stay synchronized. Additionally, `docs/ai/decision-log.md` and `docs/ai/mistakes.md` were still empty ("No entries yet") despite `docs/ai/architecture.md` explicitly stating "See `docs/ai/decision-log.md` for full rationale on: procedural asset generation..." — a factual contradiction between two canonical docs. `docs/ai/testing-strategy.md` was also left as a generic TODO stub, contradicting `docs/SETUP.md` and `docs/ai/architecture.md`, both of which already correctly describe the Playwright-based CI testing approach in use.
- **Root Cause**: Individual documentation updates (README, SETUP.md, architecture.md, CLAUDE.md/GEMINI.md/AGENTS.md) were made incrementally across several user requests without a full cross-file consistency sweep after each change, allowing `copilot-instructions.md`, `decision-log.md`, `mistakes.md`, and `testing-strategy.md` to drift out of sync with the rest of `docs/ai/`.
- **Affected Files/Modules**: `.github/copilot-instructions.md`, `docs/ai/decision-log.md`, `docs/ai/mistakes.md`, `docs/ai/testing-strategy.md`, `docs/ai/engineering-rules.md`
- **Detection Method**: Full repo-wide documentation audit requested by user — fetched and diffed every canonical doc and tool adapter file against each other.
- **Correction**: Filled in `copilot-instructions.md` Project Context to match CLAUDE.md/GEMINI.md/AGENTS.md; backfilled `decision-log.md` with the 4 decisions `architecture.md` already referenced; logging this very mistake here; rewrote `testing-strategy.md` to describe the actual Playwright smoke-test approach; fixed the stale `TIMESTAMP` placeholder in `engineering-rules.md`.
- **Prevention Rule**: After any change to `docs/ai/project-overview.md` or `docs/ai/architecture.md`, immediately grep all tool adapter files (`.github/copilot-instructions.md`, `CLAUDE.md`, `gemini/GEMINI.md`, `AGENTS.md`) and cross-referenced canonical docs (`decision-log.md`, `mistakes.md`, `testing-strategy.md`) for TODO/TIMESTAMP placeholders or claims that aren't yet backed by real entries, per this repo's own `tool-sync-policy.md` and `session-start-checklist.md` dynamic-update rules.
