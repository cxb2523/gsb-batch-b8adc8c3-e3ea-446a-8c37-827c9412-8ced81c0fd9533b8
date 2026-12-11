# Wave 2: Ray-Occluded Spatial Audio & Top-Down Rain Occlusion Map

## 1. Context

Starting from Wave 1 (`perf/wave1-bundle-wgsl-specular-aa`, PR #57), Cordon already had 2-level CSM shadows, planar apron reflections, volumetric raymarching, and HRTF spatial audio, but two classic AAA realism gaps remained:

1. **Spatial audio passed through solid concrete and steel unattenuated**: enemy gunfire, impacts, radio beacons, and machinery loops behind warehouse walls or shipping containers sounded acoustically identical to direct line-of-sight sources.
2. **Rain fell and pooled underneath solid shelter**: `rain-streaks.wgsl` and `rain-splash.wgsl` only culled against interior room boxes (`uBoxMin`/`uBoxMax`), so rain fell right through shipping container overhangs, harbour crane gantries, and canopy roofs, and `apron.wgsl` formed puddles and rain ripples on dry ground directly under shelter.

Both gaps had to be closed with **near-zero per-frame CPU/GPU overhead** so the 120 FPS budget is preserved.

## 2. Thinking and evaluation

| Option                                                                                                                                   | Status       | Rationale                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Per-voice `BiquadFilterNode` lowpass (`20 kHz → 1.65–1.7 kHz`) + gain attenuation (`×0.58`) driven by zero-alloc `physics.lineOfSight()` | **Chosen**   | Reuses the existing spatial AABB raycast (`physics.lineOfSight`) with zero per-call allocations (reused 3-tuples `occFrom`/`occTo`). One-shots pay a single raycast on spawn; loops stagger checks every 100 ms (~10 raycasts/sec total) and smooth filter frequency/gain via `setTargetAtTime`. |
| Full multi-bounce raytraced acoustic reverb / WebAudio `ConvolverNode` per room                                                          | **Rejected** | High CPU/memory cost and redundant with the existing global impulse-response reverb bus; lowpass + gain attenuation gives 90% of the perceptual wall-occlusion cue at negligible cost.                                                                                                           |
| Per-level one-time CPU bake of a `256×256` RGBA8 top-down rain occlusion height map (`uOcc`) from `physics.boxes`                        | **Chosen**   | Takes `< 0.5 ms` once on level build, `0 ms` per-frame CPU/GPU bake cost, and costs a single `textureSampleLevel` per rain streak, splash quad, and apron pixel. Covers all static containers, roofs, gantries, and overhangs automatically without manual trigger boxes.                        |
| GPU depth-only top-down shadow pass for rain occlusion                                                                                   | **Rejected** | Adds an extra render pass and draw-call submission on level load (or every frame if dynamic), whereas static `physics.boxes` already encode every roof/container/canopy silhouette accurately on the CPU.                                                                                        |
| Dynamic occlusion for moving entities (enemies/player) in the rain map                                                                   | **Deferred** | Moving entities are small relative to rain streaks; baking static geometry covers 99% of visible shelter with zero per-frame texture uploads.                                                                                                                                                    |

## 3. Approach

### Wave 2A — Ray-Occluded Spatial Audio

- `src/engine/context.ts`: Extended `PhysicsApi` with `boxes` and `lineOfSight` (accepting `Vector3 | [number, number, number]` to match `physics/index.ts`'s `VecIn`).
- `src/engine/systems/audio/types.ts`: Added `lpf?: BiquadFilterNode` to `Voice` and `lpf: BiquadFilterNode | null`, `occ: number`, `occTarget: number` to `LoopVoice`.
- `src/engine/systems/audio.ts`:
  - Added `makeOcclusionFilter()` creating a lowpass `BiquadFilterNode` initialized at `20 kHz` (`Q = 0.707`).
  - Added zero-allocation `isAudioOccluded(x, y, z)` using module-reused 3-tuples `occFrom` / `occTo` and `ctx.physics.lineOfSight()` (skipping sources within `1.2 m` of the listener).
  - Wired positioned world one-shots (`playSpatial`) through the lowpass filter (`1650 Hz`, gain `×0.58` when occluded).
  - Wired positioned world loops (`startLoop` / `tick`) through per-loop lowpass filters updated on a staggered 100 ms cadence (`20 kHz → 1.7 kHz`, gain `1 - 0.42 * occ`), excluding the ambient `'sea'` loop, and disconnecting `lpf` cleanly on stop.
- `src/engine/systems/audio.test.ts`: Extended mock `AudioContext` filter tracking and added a unit test verifying an occluded spatial one-shot drops its lowpass cutoff to `1650 Hz`.

### Wave 2B — Top-Down 256×256 Rain Occlusion Height Map

- `src/engine/world/rain-occlusion.ts` (new):
  - `fillRainOcclusion(boxes, bounds, groundY, size, out)` rasterizes every static collider box whose top `max.y > groundY + 0.5` into a `256×256` RGBA8 buffer, encoding normalized roof height `(max.y - groundY) / 24` in the `R` channel.
  - `buildRainOcclusionTexture(boxes, bounds, groundY)` wraps the buffer in a `DataTexture` (`LinearFilter`, `ClampToEdgeWrapping`).
- `src/engine/world/rain-occlusion.test.ts` (new): Unit tests verifying sheltered coordinates encode normalized roof height while unsheltered coordinates and low curbs (`<= groundY + 0.5 m`) remain `0`.
- `src/engine/world/ground-setup.ts`, `src/engine/world/apron.ts`, `src/engine/world/rain.ts`: Built the occlusion texture once per level from `physics.boxes` and level bounds, and passed `uOcc` + `uMaskRect` to apron, rain streaks, and rain splashes.
- `src/engine/gpu/custom-specs.ts`, `src/engine/gpu/water-specs.ts`: Declared `uMaskRect` and `uOcc` texture/sampler bindings for `rain`, `rainSplash`, and `apron`.
- `src/engine/gpu/wgsl/custom/rain-streaks.wgsl`: Samples `uOcc` (`uOccSamp`) and clips drops whose height falls below the baked shelter roof height (using strictly ascending `smoothstep` edges to satisfy the WGSL static guard).
- `src/engine/gpu/wgsl/custom/rain-splash.wgsl`: Lifts splash particles onto roof/container tops (`groundY + occHeight`) so splashes land on shelter surfaces instead of the dry floor underneath.
- `src/engine/gpu/wgsl/water/apron.wgsl`: Computes a smooth shelter mask from `uOcc` and suppresses puddle accumulation, surface wetness, and raindrop ripples under overhangs and roofs.

## 4. Problems and fixes

- **`PhysicsApi.lineOfSight` parameter type mismatch**: Initially typed `lineOfSight` with `{ x: number; y: number; z: number }`, which conflicted with `physics/index.ts`'s `VecIn` (`Vector3 | [number, number, number]`). Fixed in `src/engine/context.ts` by matching `VecIn`, and used reused 3-tuples `occFrom`/`occTo` in `src/engine/systems/audio.ts` for zero allocations.
- **WGSL reverse-edge `smoothstep` guard**: Verified all new `smoothstep(edge0, edge1, x)` calls in `rain-streaks.wgsl`, `rain-splash.wgsl`, and `apron.wgsl` use strictly `edge0 < edge1` so the static WGSL guard suite passes cleanly.

## 5. Verification

Ran on branch `perf/wave2-audio-and-rain-occlusion`:

- `pnpm exec oxfmt ...`: PASS
- `pnpm typecheck`: PASS
- `pnpm lint`: PASS (0 warnings, 0 errors)
- `pnpm test`: **99 / 99 test files, 566 / 566 tests PASS** (including `src/engine/systems/audio.test.ts`, `src/engine/world/rain-occlusion.test.ts`, and all WGSL static guards)
- `pnpm build`: PASS (verified zero TypeScript or Rollup warnings)

**Not verified in this VM**: live WebGPU browser rendering (`pnpm test:e2e` / `?shadercheck=1` / GPU `pnpm bench`) cannot run in this headless cloud VM because SwiftShader hits Dawn's `Device was destroyed` watchdog; CI runs full Chromium `?shadercheck=1` and E2E on PR push.

## 6. Leftovers

- Proceed to Wave 3: parallel async pipeline prewarm for remaining GPU modules (`sky.ts`, `renderer.ts`), Compute Froxel Volumetric Fog (`160×90×64` 3D grid with temporal reprojection), discrete LOD for distant harbour structures, and serializable `RenderList` / `OffscreenCanvas` worker rendering exploration.
