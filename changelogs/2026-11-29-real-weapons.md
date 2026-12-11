# 2026-11-29 Five weapons modelled on famous real guns, plus a bolt-action sniper

## 1. Context

The owner wanted one weapon per class, each modelled on the best-known gun of its class: AK-47 (assault rifle),
MP5 (SMG), Remington 870 (pump shotgun), Glock 17 (pistol) and an AWM (sniper). Look-alikes with fictional in-game
names (the owner's choice): Glock, MP5 (H&K), Remington, Accuracy International / AWM are trademarks; markings carry
no real maker or model names (a guard test checks).

## 2. Thinking and evaluation

- Keep the four slots' ids and fictional names (TR-4, VX-9, M87, P12) and rebuild their models to read as the real
  guns; add slot 5 (`awm`, "KR-338 Warden").
- The sniper needs mechanics the others lack, kept small and inside the existing systems:
  - **Bolt action**: the shotgun's post-shot cycle slot drives a bolt cycle instead of a pump: the right hand leaves
    the grip, the handle lifts about the bore axis, the bolt slides back and forward, the handle locks down; strokes
    timed to the new `bolt_cycle` sound's clicks. No blowback, never locked open; reload is a box-magazine swap.
  - **Scope**: `adsFov` per weapon (12° for the AWM) narrows the world view and scales aimed look speed with it; once
    fully aimed the gun and arms hide and the HUD draws a scope (black surround, round eyepiece, duplex reticle with
    mil dots); the crosshair hides.
  - One body shot (150) drops a lurcher (140 hp) or a spotter; 5-round magazine, 25 reserve, 45 rpm.
- AK specifics: right-side charging handle that rides the bolt carrier on every shot (`handleRides`), right-side
  safety lever (`buildRifleSelector`), reload choreography presents the right side and racks from that side
  (`ReloadRig.rackOut`), iron sights instead of the red dot.

## 3. Approach

- Models (one agent per file): `rifle-model.ts` + `markings.ts` + `TR4_RIG_SPEC` (AK), `smg-model.ts` (MP5, iron
  sights), `shotgun-model.ts` (870), `pistol-model.ts` (Glock), new `sniper-model.ts` (AWM); each with tests
  (triangle budgets, bounds, anchors).
- Sound: `ak_shot` (tr4), `sniper_shot` (awm), `bolt_cycle` (`fx-synth/weapon-shots.ts`), mapped in `audio.ts`;
  reload phase `cycle` plays the bolt.
- `weapon/catalog.ts`: `awm` entry and `AWM_RIG_SPEC`; `WeaponClass` `sniper`; `adsFov`, `boltAction`,
  `handleRides`; reflex optics removed from the AK and MP5.
- `weapon/create.ts`: bolt cycle, scoped hiding, AK selector / handle, handle side; `reload-anim.ts`:
  `buildBoltActionReloadPlans`, `rackOut`.
- `player.ts` (`adsFov`), `keybinds.ts` / `create.ts` (`slot5` on Digit5), `hud/index.ts` + `styles/game.css`
  (scope overlay).

## 4. Problems and fixes

- The scope first showed without zooming: the weapon object did not expose `adsFov` to the player; fixed.
- AWM ADS pose moved forward so the long stock stays in front of the near plane (the scope overlay covers the view).
- AK at ADS showed a big slab of stock comb under the sight line and no rear notch; the stock got a proper drop and
  the rear notch plate sits on the sight line (test added).
- Review: a reload started mid bolt cycle left the right hand on the knob through the reload and the cycle finished
  afterwards (bolt open, gun firable) — reloads now wait for the cycle (queued); the bolt is also worked after the last
  round; the bolt sound's pitch stays 1 so its clicks meet the strokes; melee unscopes; the hand follows the lifted
  knob; aim assist shrinks its cone and pull with the scope's zoom.

## 5. Verification

- Browser (Railyard, first person): all five weapons render; AWM scope overlay with 12° view (container stencils
  readable), firing plays the bolt cycle (right hand to the knob), 5 → 4 rounds; slot strip shows 5 slots.
- `pnpm test`, `pnpm typecheck`, `pnpm lint`.

## 6. Leftovers

- In-game sound balance of the new shots not checked by ear.
