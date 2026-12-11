# 2026-11-29 Real windows, taller floors and a way out of buildings

## 1. Context

The owner found the buildings crude: rooms too low, windows only a single cut-out strip, and no way to jump down
from upper floors. In code (`world/building.ts`, level files):

- Floor-to-floor height 2.6 m (≈2.45 m clear) because it had to match the one fixed-height steel stair prop.
- A "window" was a missing wall block, one 5–6 m wide × 1.1 m strip per side per upper floor, no ground-floor
  windows; offices clad like the warehouse shed (concrete band, profiled steel above), flat roof edge.
- Window strips 1.1 m tall with a 1.0 m sill: the crouched player (1.15 m) cannot fit through, and a comment in the
  control tower said the windows were placed to stop climbing out. Fall damage was never the blocker.
- Each level duplicated the storey height (`const STOREY = 2.6` "same as building.ts").

## 2. Thinking and evaluation

- Height: a real 3.3 m floor would need a 5 m+ stair run or switchback stairs that the 10–14 m buildings and their
  stair lanes cannot hold. 3.0 m floor-to-floor (2.85 m clear, a normal office minimum) keeps the existing stair lane
  and the steel stair's 0.2 m risers / 0.18 m going: the stair prop is now built to any floor height.
- Windows as modules, not holes: projecting precast sill, aluminium frame with jambs, head, mullion and a transom at
  two thirds height, glass between. Glass blocks people (so windows are not doors) and lets bullets through, like
  the rails.
- A way down: on the first two upper floors of a multi-storey building one bay on a chosen wall is a broken
  full-height panel (no glass, no collider) — walk out and drop. A 3 m drop is free; 6 m costs about 20 health;
  higher floors get no breach (close to lethal).
- Facade: multi-storey buildings get cast concrete over a plinth, floor-line string courses and a parapet with
  coping; single-storey sheds keep the warehouse cladding. `concrete_painted` was tried for the facade first and
  read as camouflage blotches at building scale in the browser; plain `concrete` reads as cast panels.

## 3. Approach

- `props/structures/access.ts`: `stairs_metal` takes `opts.height` (risers ≈ 0.2 m, cached per height).
- `world/building.ts`: `STOREY_HEIGHT = 3.0`, `WINDOW` constants, `windowBays()` (bays on chosen walls and floors,
  skipping doors, plus the breach panel), `dressWindow()`, rendered facade, string courses, parapet.
- `world/levels/types.ts`: `BuildingOpening.open`.
- Office (HQ and both west offices), Railyard dispatch office and the Berth 4 control tower use `windowBays` and
  import `STOREY_HEIGHT` instead of their own copies; relay A, lights and vantage points follow it.

## 4. Problems and fixes

- Facade material swap after the first browser look (above).
- Review: the door clash test only compared the door's bottom, so every bay above a ground-floor door was dropped on
  all floors (the Railyard office lost its breach); it now checks vertical overlap. Sill tops were coplanar with the
  wall below the opening and the parapet copings overlapped at the corners (z-fighting); both fixed.

## 5. Verification

- Browser (Harbour Office): HQ facade shows rows of framed windows with sills and string courses, breach panels on
  the east wall; inside the second floor the ceiling clears comfortably; walking out of the breach dropped the
  player from y 3.0 to 0.0 outside, alive; walking up the new stair from ground reached y 3.0.
- `building.test.ts`: bays survive above ground-floor doors, breaches on floors 1–2 only (including the Railyard
  office case), sill / head heights per floor.
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` (system Chrome).

## 6. Leftovers

- Broken panels are clean openings (no glass shards yet).
- Rendering items from the review (one interior probe per building, grime decals, higher-res bakes, rain surfaces,
  TAA / SSR) are not in this change.
