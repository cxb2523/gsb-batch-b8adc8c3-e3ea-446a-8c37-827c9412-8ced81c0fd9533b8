# Weapon switching on gamepad and touch

## Context

Found while fixing the landscape layout: only keyboard and mouse could switch weapons (`1`–`5`, wheel, `Q`). The
gamepad map had no weapon action and the touch weapon strip was display only, so pad and phone players were stuck with
the rifle.

## Thinking and evaluation

- Gamepad: the D-pad's right and down buttons were free; right cycles to the next weapon and down goes back to the
  last one, the two actions the wheel and `Q` already drive.
- Touch: the strip already shows every weapon with its number, so it becomes the control — a tap on a slot sends the
  same `slotN` action as the number keys. No new button on a screen that is already crowded in landscape.
- The tap is caught at the window in the capture phase and stopped, so it never also starts a look drag on the view.

## Approach

- `input.ts`: pad buttons 15 → `weaponNext`, 13 → `lastWeapon`; a passive capture-phase touch listener maps a touch on
  `[data-slot]` to `slotN` while playing, pressed and released at once (the press lasts the frame).
- `hud`: each slot in the strip carries `data-slot`; `game.css` makes the slots tap targets (≈48×33 px) only in touch
  mode.
- README and `llms.txt` controls updated.

## Problems and fixes

- Review: the first version used a non-passive window `touchstart` listener (it would hold every scroll on the page)
  and released the slot on touch end, which never arrives if the strip is rebuilt mid-tap, leaving the slot and its
  number key dead. Now passive, and the slot is pressed and released in the same call.

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- Headless Chrome, iPhone 14 profile in landscape with a stubbed standard gamepad: tapping "3 M87" switched from the
  TR-4 to the M87 with the view's yaw unchanged; D-pad right went to the P12, D-pad down back to the M87.
- Landscape screenshots at 844×390 and 667×375: the larger slots stay clear of the buttons.
