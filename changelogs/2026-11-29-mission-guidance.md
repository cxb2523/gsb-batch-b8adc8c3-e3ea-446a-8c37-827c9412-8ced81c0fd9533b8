# 2026-11-29 Gate hold guidance and a link to the next level

## 1. Context

Players got stuck on the Railyard after taking the keycard: going to the main gate showed no progress, no prompt and
no hint. And a finished level only offered "Redeploy" (the same map); moving on meant Settings → Map.

Causes (traced in code, then reproduced in the browser by walking the route):

- The hold ring sat on the control cabinet (`hold.pos = [GATE_CABINET_X, 0, GATE.z - 1.2]`, radius 4.5), 5.6 m from
  the gate's middle: standing in front of the gate leaf was outside it.
- After the card, nothing showed the hold: the prompt only exists for untaken relays, the objective text was fixed,
  and `ObjectiveProgress {id: 'hold'}` had no HUD listener.
- Standing at the gate during the hold showed "The gate's locked. It wants the card." although the card was taken.

## 2. Thinking and evaluation

- Move the ring rather than add a second interaction: the gate is where players go.
- Show progress where the player already reads the task (the objective line), updated silently (no retyping).
- Next level: the level is built once per page load, so in-place loading needs a re-entrant world teardown (large).
  For now the debrief links to the next map in story order (`LEVEL_DEFS` order) through the existing reload path,
  with one line of story glue per level.

## 3. Approach

- `world/levels/railyard.ts`: hold ring centred between the gate's middle and the cabinet, radius 6.5. Balance note:
  the crate stack at (−1.8, 21.5) and its cover point are now inside the ring, so the gate can be held from cover.
- `systems/game.ts` `updateHold`: objective line shows "… · 45%" inside the ring and "… · 12 m away" outside; a
  radio call at half charge (`ui.radioHoldHalf`, Railyard variant); the "wants the card" toast is off while holding.
- `systems/hud/index.ts`: debrief gets a primary "Continue: <next map>" button (`data-act="next-level"`, reuses
  `pickLevel`) and a story line (`ui.nextBrief.<level>`); "Redeploy" stays. The last level keeps Redeploy as primary;
  daily runs (level fixed by the date) show no Continue. Numbers on the objective line follow the locale's digits.
- New keys in all eight locales: `ui.objProgress`, `ui.objDistance`, `ui.radioHoldHalf(.railyard)`, `ui.continue`,
  `ui.nextBrief(.railyard|.office)`.

## 4. Problems and fixes

- None in code; the browser pass found the contradicting toast above.

## 5. Verification

- Browser (dev server, Chrome pane), Railyard: took the keycard, stood 15 m south of the gate ("… · N m away"), then
  in front of the gate leaf (old ring missed this spot): progress rose ("… · 26%"), the gate opened at 100%, walking
  through completed the level, the debrief showed "Continue: Harbour Office" with the story line, and clicking it
  loaded `?level=office`.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (locale key and placeholder parity included), `pnpm fmt:check`.

## 6. Leftovers

- In-place level loading behind a location card (no reload) needs world/physics/nav teardown.
- The story lines are new copy; review the tone against the radio script.
- A ground spawn at (−1.5, 0, 24) lies inside the ring (it was inside the old one too); `pickSpawn` does not exclude
  it.
- The debrief hint "Enter — redeploy immediately" sits under the secondary button; no Enter handler was found on the
  debrief, so the hint may already be stale (not changed here).
