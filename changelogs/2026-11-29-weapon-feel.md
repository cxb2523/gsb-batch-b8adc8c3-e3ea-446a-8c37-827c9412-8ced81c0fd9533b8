# 2026-11-29 Weapon feel: per-class reloads, weight, reload cancel, new models and shots

## 1. Context

The owner found the holding pose and reloads stiff next to AAA shooters, and the four weapons crude and without
character. In code:

- TR-4, VX-9 and P12 shared one reload choreography (`buildReloadPlans`), differing only by a time scale: the pistol
  did a rifle pouch trip and charging-handle hook. Segment timing came from distance / constant speed.
- All four weapons used the same spring constants (sway, recoil, bump), so a pistol and a shotgun had the same weight.
- Box and pistol reloads could not be interrupted (only the shotgun tube reload could).
- VX-9 / M87 / P12 were 22–36 plain boxes each (~0.35–0.6k triangles), and all four played the same `rifle_shot`
  sample, pitched.

## 2. Thinking and evaluation

How AAA viewmodels get their weight (CoD MW-era, Battlefield, Tarkov): authored per-weapon clips with their own
rhythm (fast tear-out, deliberate seat), anticipation and follow-through on the gun as well as the hands, per-weapon
mass in the procedural layers (sway, recoil, settle), and clips that can be cancelled into sprint or fire with a short
blend. Within this procedural system:

- **Per-class choreography**: pistol — thumb drops the magazine at once (a speed reload, tactical too), the gun rolls
  toward the face, the palm drives the new magazine home, on empty the thumb snaps the slide stop; SMG — the rifle's
  swap at its own tempo, and on empty the support hand grabs the forward charging handle, pulls and strikes it down
  (the bolt releases on the strike).
- **Weight**: springs rescaled per weapon from a loaded mass (TR-4 3.4 kg reference; stiffness × (3.4 / m)^0.6,
  damping × its square root so the damping ratio stays): the pistol settles quickly, the shotgun lags and sways
  further.
- **Cancel**: a fresh Fire (rounds in the gun, bolt forward) or Sprint press ends a box / pistol reload only before
  the magazine leaves the gun or after the new one is seated, so ammo never disagrees with the model; the hand, gun
  and grip blend back to rest over 0.15 s.
- **Models and sound** (built by separate agents, one file each): bevelled, detailed VX-9 (two-tone PDW, rail,
  reflex box, folding stock), M87 (lathed barrel and tube, slotted heat shield, side saddle with shells, ghost ring),
  P12 (chamfered slide with cut serrations, ejection port, three-dot sights, stippled frame); each weapon gets its own
  synthesized shot (`smg_shot`, `shotgun_shot`, `pistol_shot`) and tail weight.

## 3. Approach

- `weapon/reload-anim.ts`: `buildPistolReloadPlans`, `buildSmgReloadPlans`, `track()` helper; rifle plan unchanged.
- `weapon/create.ts`: plan builder by class, `applyHandling(mass)`, reload cancel with `cancelBlend`.
- `weapon/catalog.ts`: `mass` per weapon; `reloadSpeed` as each plan's tempo (VX-9 1.12, P12 0.65); `shotPitch` /
  `shotGain` back to 1 now that each weapon has its own sound.
- `weapon/smg-model.ts`, `shotgun-model.ts`, `pistol-model.ts` (+ tests: anchors unchanged, triangle budgets 6000 /
  6500 / 4500, bounds); `fx-synth/weapon-shots.ts`, `bank.ts`, `audio.ts` (sound by `weaponId`).

## 4. Problems and fixes

- The first pistol presentation (magwell show × 1.35) rolled the gun out of frame and filled the view with the
  support sleeve; reduced to × 0.8 and re-checked frame by frame in the browser.
- The VX-9 empty reload came out shorter than the tactical one (1.17 s vs 1.5 s); its slap steps were slowed a little
  (1.26 s). It stays shorter: the empty magazine drops free instead of being pulled.
- Review: the bolt / slide release cue only ran inside the charging-handle rack block, so the pistol (no rack) never
  released its slide after an empty reload — now runs on its own, checked in the browser (start → magout → magin →
  bolt → done). Cancelling after the bolt dropped stored a stale `mag_in` checkpoint (the next reload loaded nothing)
  — now uses `checkpointForTime`, checked: the next reload refills to 30. A cancel blend could resume after a later
  reload; cleared when a reload starts or is cancelled.

## 5. Verification

- Browser (Railyard, first person): all four weapons render with the new models; the pistol empty reload frozen at
  0.2 / 0.45 / 0.7 s stays in frame; reload durations TR-4 1.79 / 1.80 s, VX-9 1.48 / 1.26 s, P12 1.26 / 1.36 s
  (tactical / empty), M87 tube unchanged; on the TR-4, Fire right after starting a reload cancels it (the shot fires),
  Fire after the magazine is out does not and the reload completes to a full magazine, Fire after the bolt drops
  cancels the tail. The pistol's pre-magout window is short (~90 ms), so in practice it cancels after the seat.
  Sprint-cancel is not verified in the browser.
- `pnpm test` (new reload-plan, model and sound tests), `pnpm typecheck`, `pnpm lint`, `pnpm build`,
  `pnpm test:e2e` (system Chrome).
- Not verified by ear: the new gunshots' mix (offline measurements only).

## 6. Leftovers

- `?show=weapon` inspection poses render nothing (the weapon root ends up at NaN) — already so on main.
- Right hand regrip / thumb layer, inspect on a key, ADS breathing are not done.
