# 2026-11-29 Reuse scene-draw's per-draw objects across frames

## 1. Context

`gpu/scene-draw.ts` built fresh objects for every draw on every frame: a `Prepared` record and a bounding-sphere
tuple in `prepare()`, a `SortItem` per visible draw in every pass (main, reflections, both shadow cascades), and in
`materialGroup()` a views tuple plus a closure. At ~1.5k draws that is thousands of short-lived objects per frame.

## 2. Thinking and evaluation

- Pools owned by scene-draw: `preparedPool` (entries overwritten in place, each with its own sphere tuple and a
  `hasSphere` flag instead of `null`), `sortPool` (cursor reset at the start of each encode call; items never outlive
  their pass), and `materialGroup` comparing the three views directly.
- Safe because nothing keeps these objects across frames: the cached world RenderBundle copies the values it needs
  (`BundleEntry`), and no map is keyed by `Prepared`.
- Not done: per-frame `writeObjectSlot` uploads of off-screen / static draws (bigger change; separate item).

## 3. Approach

Only `gpu/scene-draw.ts` changes; draw order, culling and output are identical.

## 4. Problems and fixes

- None.

## 5. Verification

Production builds, Apple Silicon Mac, headless Chrome, DPR 1, vsync, `?dynres=0`. Baseline = the previous commit.

- **Allocation** (CDP `HeapProfiler` sampling, 512 B interval, collected objects included, yard after deploy, 3 s, 3
  rounds): **464 → 407 KB allocated per frame (−12%)**; rounds 463.7 / 466.4 / 464.5 vs 405.5 / 407.3 / 408.4.
- **CPU** (`pnpm bench --walk`, 5 rounds): prepare 0.19–0.26 ms and encode 0.36–0.65 ms in both builds, inside the
  round-to-round spread; CPU is not the bottleneck here, the gain is less GC pressure.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (500/500).

## 6. Leftovers

- ~400 KB/frame is still allocated elsewhere (extract, systems, HUD); a heap-sampling pass per module would find the
  next largest sources.
