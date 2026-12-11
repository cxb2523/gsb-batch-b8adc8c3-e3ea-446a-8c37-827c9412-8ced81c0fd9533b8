# 2026-11-29 Aim assist option (default off)

## 1. Context

Requested: an aim-assist option in Settings, off by default, subtle rather than sticky, one behavior for every input
device (no per-device tuning).

## 2. Thinking and evaluation

- View only: shots are never bent (`combat.playerShot` untouched), so the assist cannot land hits the player did not aim.
- Two small effects, both fading smoothly from the target's centre to the cone edge:
  - **Slowdown**: look input × (1 − 0.35 · w) while the crosshair is near a target.
  - **Pull**: at most 0.055 rad/s (≈3°/s), and only while the player is already turning or moving, so a still
    crosshair is never dragged.
- Not sticky: no effect during a flick (look faster than 1.8 rad/s — a rate, so 30 / 60 / 144 Hz behave the same),
  beyond 45 m, or without line of sight
  (one raycast per frame, only for the best candidate). Cone ≈4°, ×1.35 while aiming down sights.
- Rejected: per-device strengths (asked for one behavior), snap-to on ADS (feels like a lock-on).

## 3. Approach

- `systems/aim-assist.ts`: `assistLook()` (pure; constants with their reasoning) and `aim-assist.test.ts`.
- `systems/player.ts`: applies it before the look update when `input.aimAssist`; candidates are live enemies' body
  centres (`ENEMY_REACH[type].lift`), pooled.
- Settings: `HudSettings.aimAssist` (default `false`, stored only when exactly `true`), a toggle row under Invert Y,
  `input.aimAssist`; `ui.aimAssist` in all eight locales.

## 4. Problems and fixes

- First browser trial targeted a hovering spotter 5 m up, outside the cone: as designed, nothing happened. Retested
  on a ground lurcher.

## 5. Verification

- Browser (dev server): the toggle shows Off by default, flips `input.aimAssist`, persists in `cordon.settings.v1`.
- Lurcher 12 m ahead, crosshair 2° (0.035 rad) off, 1.5 s: assist off + strafing → 0.035 rad; on + strafing →
  0.0106 rad (≈1.4°/s); on + no input → 0.035 rad (no drag).
- `pnpm test` (8 new cases: slowdown, pull and its direction, flicks at 60 / 144 Hz, ADS cone, range, line of sight), `pnpm typecheck`, `pnpm lint`.

## 6. Leftovers

- The pull measures against the view without recoil, and a crouched lurcher's aim point stays at standing height.

- Strength is fixed; tune by feel after playtests (constants at the top of `aim-assist.ts`).
