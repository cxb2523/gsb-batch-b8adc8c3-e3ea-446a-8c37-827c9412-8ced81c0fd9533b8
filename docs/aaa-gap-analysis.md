# Gap vs. AAA shooters

> This doc compares visuals and technology. Content and gameplay gaps are in [content-gap-and-roadmap.md](content-gap-and-roadmap.md).

Cordon is a rainy-night container-port first-person shooter. Today: PBR (GGX + sky IBL + interior probe), 2-level CSM + PCSS (hardware PCF), wet-ground & sea planar reflection, screen-space contact shadows (SSCS), static chunk discrete LOD, procedural baked albedo / ORM, rain / splashes / particles / sea / seagull shaders, post (SSAO, volumetric light, local exposure, bloom, AgX, grain, FXAA), MSAA 4×, dynamic resolution, frustum culling, and basic HRTF spatial audio.
Missing: GI, TAA / upscaling, froxel volumetric fog, non-planar Hi-Z SSR, GPU-driven rendering (MDI Count), animation blending, and ray-occluded audio / reverb zones.

## How AAA does it (2023–2026)

- **Global illumination**: three paths.
  - Precomputed probe GI: CoD uses volume probes for irradiance + reflection probes ([Activision research](https://research.activision.com/), [SIGGRAPH 2024](https://advances.realtimerendering.com/s2024/index.html)).
  - Real-time probes: ARC Raiders (UE 5.3) **dropped** Lumen, Nanite, VSM for RTXGI (DDGI-style probes), which helped frame rate ([coverage](https://tech4gamers.com/arc-raiders-unreal-engine-5-optimization/)). Stalker 2 uses software Lumen + Nanite and often dips below 60 fps ([PC Gamer](https://pcgamer.com/hardware/stalker-2-heart-of-chornobyl-performance-analysis-everyone-gets-ray-tracing-but-the-entry-fee-is-high)).
  - Path tracing: RE Requiem / Pragmata use ReSTIR GI + SER + DLSS ray reconstruction, RTX-only, fallback to probe GI ([GDC 2026](https://docswell.com/s/CAPCOM_RandD/5DM2NL-gdc2026-implementing-real-time-path-tracing-in-re-engine)).
- **Reflections**: ray tracing is a high-end option. Battlefield 6 **skipped ray tracing at launch** for performance, using SSR + probes ([PC Gamer](https://www.pcgamer.com/hardware/we-wanted-to-focus-on-performance-battlefield-6-developer-explains-why-ea-is-skipping-ray-tracing-at-launch)).
- **Anti-aliasing**: mostly TAA or temporal upscaling (DLSS / FSR / XeSS / TSR). MSAA is largely gone.
- **Shadows**: CSM + screen-space contact shadows; UE5 games use virtual shadow maps.
- **Geometry**: GPU-driven culling, meshlets. Alan Wake 2 uses mesh shaders for per-meshlet occlusion; UE uses Nanite / HLOD.
- **Volumetrics and rain**: froxel fog + light injection (Wronski 2014). Rain: wetness (darker albedo, lower roughness), height-based puddles, animated ripple normals, top-down “rain occlusion depth” to keep sheltered areas dry ([Wronski](https://bartwronski.com/2014/05/09/digital-dragons-2014-slides/), [Tatarchuk](https://advances.realtimerendering.com/s2006/Tatarchuk-Rain.pdf)).
- **Animation**: motion matching ([GDC](https://www.gdcvault.com/play/1022985/Motion-Matching-and-The-Road)), IK, procedural recoil and sway layers.
- **Audio**: occlusion / blocking rays, reverb zones, HRTF.
- **Frame rate**: 60 fps on consoles, 120 Hz modes where supported.

## What browser WebGPU can do

- Limits: **no hardware ray tracing** (compute BVH / SDF software traces only); no mesh shaders; multi-draw-indirect still experimental; bindless in proposal; timestamp quantizes to 100 µs.
- Available: subgroups (Chrome 134), shader-f16 (Chrome 120), single `drawIndexedIndirect`.
- Reference implementations: three.js `TRAANode` / `TAAUNode` (TAA and TAA upscale; requires MSAA off), `SSRNode`; [nanite-webgpu](https://github.com/Scthe/nanite-webgpu) (meshlet + Hi-Z); [PlayCanvas indirect](https://developer.playcanvas.com/user-manual/graphics/advanced-rendering/indirect-drawing/); [Speedball GI](https://cdn.jsdelivr.net/npm/speedball-gi@0.6.6/README.md) (WebGPU DDGI); [three.js volumetric light example](https://threejs.org/examples/webgpu_volume_lighting).

## Gap list (sorted by value for this game)

| #   | Item                      | AAA approach                              | Web-feasible version                                                                                                                                    | Visual payoff                                     | GPU cost              | Effort                                                 |
| --- | ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------- | ------------------------------------------------------ |
| 1   | Full rainy surfaces       | Wetness, puddles, ripples, rain occlusion | Ripple normal atlas or compute ripples; height / vertex-color puddle mask; low-res top-down rain occlusion depth (dry under cover, blocks rain streaks) | Very high for this level                          | Low                   | S–M                                                    |
| 2   | Volumetric fog / god rays | Froxel + injection + temporal filter      | Compute froxel grid (~160×90×64) sampling CSM; sodium and spotlight cones; rain scattering                                                              | Very high at night                                | Medium (~1–2 ms est.) | M                                                      |
| 3   | TAA / temporal upscale    | TAA, DLSS/FSR/TSR                         | Jittered projection + motion vectors (skinned mesh and gun) + variance clipping; replace MSAA 4× + FXAA; upscale with dynamic resolution                | High: stable wet highlights, less rain flicker    | Usually below MSAA 4× | M (rain and particles need reactive mask for ghosting) |
| 4   | SSR beyond planes         | SSR + probes                              | Hi-Z SSR on containers and non-planar puddles, probe fallback; keep planar reflection on main ground                                                    | Medium–high                                       | Medium                | M                                                      |
| 5   | Diffuse GI                | Probes / DDGI / Lumen                     | Static level: offline probe grid cheapest; add DDGI-lite when lights move                                                                               | Medium–high (bounce under cranes, between stacks) | ~0 when baked         | Bake S–M; DDGI L                                       |
| 6   | Contact shadows           | Screen space                              | Short depth steps toward sun and key light                                                                                                              | Medium (props and gun “grounded”)                 | Low                   | S                                                      |
| 7   | Clustered lights          | Clustered / tiled forward                 | Compute light assignment; many lamps and muzzle flashes                                                                                                 | Medium                                            | Low–medium            | M                                                      |
| 8   | GPU-driven culling        | Meshlets, Hi-Z                            | Compute frustum + Hi-Z, write indirect args, per-call `drawIndexedIndirect`                                                                             | Low visually; high CPU / frame stability          | Low                   | M–L                                                    |
| 9   | Weapon feel               | Procedural recoil, sway, IK               | Spring recoil, sway, gait, inertia; two-bone hand IK ([viewmodel-and-animation-plan.md](viewmodel-and-animation-plan.md))                               | High feel                                         | Negligible            | S                                                      |
| 10  | Audio                     | Occlusion, reverb, HRTF                   | Web Audio HRTF `PannerNode` + ray occlusion for lowpass/gain, convolution reverb zones, layered rain surfaces                                           | High immersion                                    | CPU only              | S–M                                                    |
| 11  | LOD / HLOD                | Nanite / HLOD                             | meshoptimizer discrete LOD (containers, cranes)                                                                                                         | Low–medium                                        | Saves GPU             | M                                                      |

Suggested order: 1 → 3 → 2 → 6 → 9 / 10 → 5 (bake) → 4 → 7 → 8.
Note: GPU costs are estimates, not measured on Cordon; TAA on rain and particles needs reactive / transparency masks (industry practice, inferred).
