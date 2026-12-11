# Map expansion plan: grow Berth 4 into a full port

Process and engineering conclusions in [design-notes.md](design-notes.md).

User feedback: “the map feels small and flat.” On a top-down view, playable space is roughly 45 × 45 m: one shed, a dozen rows of single-stack containers, one crane, one ship, empty concrete around the edges, almost no vertical variation. Plan: expand this map into a full port first, then build new maps (see [content-gap-and-roadmap.md](content-gap-and-roadmap.md)).

## Goals

- Footprint: ~200 × 150 m along the quay, extending inland.
- Several districts, each distinct visually and in combat:
  - Container stacks: three to four high, maze-like routes and vertical play;
  - Enterable warehouses: indoor fights;
  - Multi-story control building: overview of the map;
  - Truck gate;
  - Rail yard and tank farm;
  - Boardable ship decks and crane walkways: vertical combat.
- New districts authored as “parts + positions” data. Keep the existing hand-placed block as one district; do not rewrite it.
- Constraints unchanged: all content generated in the browser; 60 fps on M3; first-load time must not regress.

## Blockers in the current codebase

1. **Collision is brute force**: all colliders are AABBs in one array (`physics/index.ts:42`). Movement, rays, and LOS scan the whole array each frame; 4× more boxes means spatial hash first.
2. **Bounds hard-coded in many places**:
   - `worldBounds` in `core/prelude.ts`;
   - nav grid extent (`materials/index.ts:589`);
   - land/sea split `quayX`: physics, nav bounds, player safety;
   - spawn fallback bounds (`systems/game.ts:790`);
   - ground height and line mask rects (`world/ground-setup.ts` `fieldRect`, `world/apron.ts` `paintedArea`, from level field and yard data);
   - sea mesh;
   - Absolute coords for crane, ship, fences, extraction points.
3. **Merged mesh covers the whole map**: `setCastReceiveShadow` merges static scene per material; bounds equal full map, frustum culling ineffective. Distant shadow cascade only covers ±60 m.
4. **Single interior only**: probes, wetness, post read `interiorBoxes[0]`. Warehouses and control building need multiple interiors.
5. **Single-layer navigation**: A* expands at most 9000 nodes; long paths fail on a bigger map; lurchers cannot use height.
6. **Ground texture density**: mask ~0.08 m/pixel, lines ~0.034 m/pixel. At 200 m scale it blurs—author lines per district.

## Steps

One PR per step. Each step: behavior unchanged and verified before the next.

| Step        | Content                                                                                                                                                                                                                                          | Acceptance                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| F1          | ~~Spatial hash for collision~~: **deferred**. Measured 552 boxes: ray ~4 µs, ground height ~2 µs, full sim ~0.2 ms; 4× boxes ~0.8 ms; GPU is the bottleneck. Revisit when sim exceeds 2 ms                                                       | —                                     |
| F2          | Bounds, `quayX`, nav extent, spawn fallback from LevelDef; keep current numbers                                                                                                                                                                  | Screenshots and draw counts unchanged |
| F3          | Static scene merged by grid chunks: **done with D1**, 24 m chunks (north-stacks-district). Chunks slower on small map; without chunks after expansion old area lost 16–22%; with chunks recovered, some views beat pre-expansion                 | Done                                  |
| F4          | Multiple interiors; ground lines per district                                                                                                                                                                                                    | Shed interior unchanged               |
| D1…         | District system, then districts one by one: container stacks first (reuse `place` / `stack`, add stairs/walkways), then warehouse, control tower, gate, yard                                                                                     | Per district: screenshot, probes, FPS |
| D1 progress | District system + north container stacks: **done**. West gate road (checkpoint, reefer zone, laydown): **done**. North works area (enterable warehouse + four-story control, building parts + F4 interiors): **done** (works-district-buildings) | —                                     |
| Leftovers   | Ground lines (new districts use `line` parts), wave audio position, lights in buildings: **done** (map-polish). Puddle height map from level field covers full apron; KEEP CLEAR at old relay A remains                                          | —                                     |
| P           | Distant LOD, cascade range, nav cap or partitioned nav                                                                                                                                                                                           | Full scene 60 fps on M3               |

Direction 2 (new map) after D steps, reusing district system and part library. First new map “port office district” **done** (office-map), selectable in settings.
