# Phones in landscape, and a fire-mode button that only shows when it does something

## Context

Playtest on a phone: the game only felt usable in portrait. In landscape (about 844×390) the title menu ran off the
bottom of the screen after "Challenges" with nothing to scroll, and in play the touch buttons sat on top of the weapon
slots and objective markers. The touch "MODE" button also did nothing on four of the five weapons.

## Thinking and evaluation

- Shooters on phones are played in landscape, so landscape is the primary layout; portrait keeps working and gets a
  one-time hint when a mission starts. (Locking orientation was rejected: the browser can only lock in fullscreen, and
  menus are fine either way.)
- The fire-mode button switches auto / semi, which only the TR-4 and VX-9 have; it now shows only for those and says
  which mode is on, instead of a generic "MODE" that silently does nothing elsewhere.
- The in-app browser can only emulate touch below 768 px wide, so the checks ran in headless Chrome with an iPhone 14
  profile (touch, mobile UA) in both orientations.

## Approach

- `game.css`, `@media (max-height: 520px) and (orientation: landscape)`: the title becomes two columns (words and links
  left, the menu right); the touch HUD puts the ammo beside the pause button and arranges the buttons in the band below
  it; the objective text is smaller.
- `hud`: a one-per-visit message (`ui.rotateHint`, eight locales) when a mission starts in portrait on touch; the
  `.t-mode` button follows `weapon.fireModes` (new field on the weapon object, updated on switch) and shows the mode in
  use; after a language change the next frame puts the label back.

## Problems and fixes

- Review: on notched iPhones the safe-area inset moved the ammo panel under the pause button (headless emulation has no
  insets); it now sits at the inset plus a fixed gap. On ≈568×320 phones the ammo panel reached the jump button; the
  weapon name and mode line hide below 360 px height. A touch UI built mid-mission kept a stale mode button; the HUD
  remembers the state only once the button exists. The title grid gives the menu's extra height to an empty first row,
  and the left column has explicit rows (auto-placement had put the rule above the wordmark at 667×375).
- The first check script tapped the screen to switch on touch mode at the spot where the new layout puts Deploy, and
  started the game; it now taps the top bar.

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- Headless iPhone 14 (844×390, 390×844) plus 667×375 and 568×320, before and after screenshots: landscape title fits on one screen with all five entries and the
  source links; landscape play has no overlap between buttons, ammo, slots and markers; portrait unchanged.
- zh-CN: the portrait hint appears on deploy; the mode button reads 全自动 on the TR-4, is hidden on the P12, and a tap
  switches it to 半自动 (fire mode `semi`).

## Leftovers

- Touch players have no way to switch weapons (the slot strip is display only); worth a tap target or swipe.
- Not tried on a physical phone.
