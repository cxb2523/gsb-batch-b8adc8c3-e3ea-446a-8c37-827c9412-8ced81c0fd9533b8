# Weapon edge wear, breathing and movement inertia

## Context

Follow-up to `2026-11-29-weapon-finish-and-shape.md`: with rounded bevels in place the weapons still looked factory
new and evenly coated, and the viewmodel moved stiffly — the gun offset followed the move input instantly and there was
no breathing or aim sway.

## Thinking and evaluation

- Edge wear could be baked per vertex (convexity at build time) or derived in the shader. The shader route needs no
  geometry or vertex format change and covers all five weapons at once: the rounded bevels now give the interpolated
  normal a strong, measurable curvature (~780 /m on a 1.28 mm bevel; the barrel ~100 /m, flat faces 0). Screen-space
  derivatives are per 2×2 pixel quad, which is fine at viewmodel distance.
- A first pass marked every bevel evenly and read as an outline; wear is now gated by two noise masks (handling patches
  and fine chips).
- Inertia: an underdamped spring per move axis, mass-scaled like the other handling springs, instead of the instant
  input offset. Breathing and the ADS figure-eight are small sines; ADS sway scales with weapon mass.

## Approach

- `draw.wgsl`: curvature from `dpdx/dpdy` of the interpolated normal and world position (raw derivatives, not the
  mirrored `posDx/posDy`), taken in uniform control flow; `wear` and `cavity` for `FLAG_RIFLE` objects. Worn edges show
  bare metal on anodised, phosphate and cerakote finishes; lighter, duller polymer and wood. Cavities darken.
- `create.ts`: springs `mvX`/`mvY` (k 55, c 10) in the reset list and the mass-scaled handling list; breathing
  (~0.23 Hz) lifts and tips the gun, reduced in ADS; ADS figure-eight sway scaled by mass / 3.4 kg; roll leans with the
  move spring's velocity.

## Problems and fixes

- The shader's existing `posDx/posDy` carry the mirror sign and a negated y; using them for curvature would flip the y
  term. Curvature uses its own raw derivatives.
- Review: curvature was first the mean of the two screen axes, which halves a bevel's (a cylinder has none along its
  axis), so most bevels barely reached the threshold and parts with the smaller authored bevel wore more than the rest.
  Wear now uses the larger axis and cavities the smaller.
- The browser pane was hidden during testing, so rAF was throttled (5 frames in 2.6 s) and real-time sampling of the
  inertia was not possible; the spring was simulated at 60 fps with the game's own integrator instead.

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- Same-view screenshots (reload frozen at t = 0.9) of AK and AWM before and after the wear.
- Inertia spring at 60 fps: 98 % of a step at 0.4 s, 5 % overshoot, settled by 1 s (was instant).

## Leftovers

- Breathing / sway / inertia were not felt in live play here (hidden pane); worth a hands-on check.
- Scene: 2048 bakes on high quality, puddles and reflections; `?show=weapon` inspect poses.
