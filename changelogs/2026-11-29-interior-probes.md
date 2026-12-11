# 2026-11-29 One interior probe per building, and plain painted walls

## 1. Context

Interiors are lit and reflect through a prefiltered cube "probe". The renderer captured one probe at the first
interior box only, so every other building's interior sampled the first building (wrong light colour and wrong
reflections). Separately, `concrete_painted` — the inner skin of every building wall and the ceilings — used the concrete surface with
strong macro variation and grime, and read as camouflage blotches across whole walls in the browser.

## 2. Thinking and evaluation

- Pack one probe per building (up to 4, the same cap the volumetric and composite passes use for interior boxes) into
  a cube-map array; each fragment picks the box containing it, else the nearest. Capture cost is load-time only.
- Painted walls: lowering the macro / grime values alone did not help (the blotches are baked into the concrete
  surface); the paint surface with low variation gives one even coat with faint streaks.

## 3. Approach

- `gpu/renderer.ts`: `captureProbe(box)` per box, packed by `copyTextureToTexture` into a `cube-array`
  (6 layers per probe); `sky.ts` cubes gain `COPY_SRC`.
- `gpu/scene-draw.ts`: frame uniform 896 → 1024 bytes with `probeMin` / `probeMax[4]`; `envAux.y` carries the probe
  count; binding 5 is a `cube-array`.
- WGSL: `probeLayer(p)` and `envSampleAt(dir, rough, interior, layer)` in `scene/lighting.wgsl`; `scene/draw.wgsl`
  picks the layer from the fragment's world position. Other callers keep `envSample` (layer 0).
- `materials/decals.ts`: `concrete_painted` (wall inner skins and ceilings) on a `paint_wall` stamp — the paint surface
  with almost no chipping (`p` 0.04, no rust or bare steel) — with `tint: 1` (as the other paint materials; the
  concrete-tuned `tint: 2` darkened it by about half) and macro `[0.05, 0.06, 0.35, 0.08]`.
- `scene/draw.wgsl` only searches the probe boxes for interior-lit fragments.

## 4. Problems and fixes

- First material attempt (macro only) unchanged on screen; switched surface.
- Review: the paint surface kept the concrete-tuned tint mode (walls about half as bright) and baked steel chips
  (primer, rust) onto walls; fixed with `tint: 1` and the low-chip `paint_wall` stamp, checked again in the browser.

## 5. Verification

- Browser (Harbour Office): 5 interior boxes, 4 probes captured, no GPU errors; HQ and west office interiors render;
  painted walls now even.
- `pnpm test:e2e` (8/8, includes compiling every shader with the browser's compiler), `pnpm typecheck`, `pnpm lint`,
  `pnpm test`.
- Not measured: load-time cost of the extra captures (each was ~0.1 s GPU per the performance notes).

## 6. Leftovers

- Levels with more than 4 interiors (Harbour Office has 5) share the nearest probe for the rest.
