# Hold meter under the crosshair, pickups on the use key, aim assist that shows and works

## Context

Playtest reports:

1. Railyard, after the keycard: standing by the gate panel, the charge only showed in the objective line in the top-left
   corner, so players did not notice it was charging or that leaving the ring drained it.
2. Pickups were taken by walking over them and looked like the props around them; there was no prompt.
3. The aim-assist toggle "would not turn on" and felt like it did nothing with a mouse.

## Thinking and evaluation

- Capture zones in shooters (Domination, Conquest) put the capture bar at the centre of the view and say how far the
  zone is when the player is out of it; the corner objective stays a task list. Hence a meter under the crosshair, with
  existing strings (the level's hold label, "{objective} · {m} m away"), so no new translations for it. Red is reserved
  for charge actually being lost; on the way there it is plain directions.
- Pickups: a marker over each nearby pickup and a tap prompt, the common pattern. F is melee here, so the pickup uses the
  use key (E / gamepad Y / touch button) — tap, while objectives use hold. Taking only on a press also stops the walk-over
  waste of a pickup the player did not need; when it is not needed the prompt says so.
- Aim assist: reproduced in the browser — clicking the toggle did set `input.aimAssist` and saved it, but the button kept
  showing "Off" (the handler never refreshed the labels). Line of sight to enemies was checked and works; the effect was
  simply too weak with a mouse (35 % slowdown, 3°/s pull in a 4° cone, off above 100°/s).

## Approach

- `hud` `setZone(label, share, outside)` → `.h-zone` at 58 % height; `game.ts` `updateHold` feeds it, and it is hidden on
  reset, completion, death and run end.
- `pickups.ts`: `focus` (closest untaken pickup within 2 m, roughly in view), taken on `input.pressed('interact')` when
  needed; `give(kind, apply)` also answers "how much would it give". `hud`: `.h-pm` marker over each pickup within 12 m
  (fades out), prompt `.h-pick` ("Pick up ammo / medkit", "Ammo / Health full"), the touch use button follows either
  prompt; four new strings in all eight locales.
- `aim-assist.ts`: cone 5°, 50 % slowdown, 7°/s pull, flick cut-off 140°/s; `hud` refreshes the toggle label.

## Problems and fixes

- The pickup marker sat right under the prompt for the pickup in reach; that marker is now hidden while its prompt shows.
- Review: a tap meant to start a relay or the keycard (same key, 2.2 m reach) would also take a needed pickup beside it,
  silently and against the "no pickups" challenge. Pickups now leave the use key alone while the hold prompt is up
  (`hud.interactPrompt()`); checked in the browser with an ammo box moved next to the keycard.
- Review: the stronger friction jumped from ×0.5 to ×1 at the flick cut-off; it now fades out over the last 40 % below it.
- Review: the pickup prompt steps below the hold meter while both show (short landscape phones); the touch use button
  lights only when the pickup is needed; `reset()` clears the focused pickup.

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- Browser (`?level=railyard`): keycard taken with E; meter neutral at 36 m, "Gate panel 14 % … 35 %" inside, red
  "Gate panel · 6 m away" with the charge falling outside. Pickup: marker over an ammo box from 6 m, "Ammo full" with a
  full reserve, "[E] Pick up ammo" at 60 rounds, E took it (60 → 120). Aim assist toggle shows On / Off.

## Leftovers

- Aim-assist strength was not tried by hand with a mouse here; it is tuned from the numbers.
