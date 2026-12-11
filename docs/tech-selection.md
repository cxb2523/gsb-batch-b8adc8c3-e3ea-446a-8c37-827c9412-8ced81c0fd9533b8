# Tech selection: TS + WebGPU, or Rust / wasm?

## First: not either/or

The browser’s one modern GPU API is **WebGPU**. Rust engines (Bevy, custom wgpu) in the browser still call WebGPU; WGSL shaders port across options.
The real split: **what language runs CPU-side** (game logic, mesh gen, physics, render submission) and **how often you cross the JS boundary**.

Options:

1. **TS + native WebGPU** (current)
2. **TS renderer + Rust/wasm hot modules + WebGPU compute**
3. **Full engine in Rust (Bevy or custom wgpu) → wasm**
4. **JS engine WebGPU backend** (Babylon.js, three.js WebGPURenderer/TSL, PlayCanvas)

## Comparison

| Dimension                     | (1) TS + WebGPU                   | (2) TS + Rust hotspots + compute                                | (3) Full Rust → wasm                                                  | (4) JS engine                                                                                       |
| ----------------------------- | --------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| GPU perf                      | Same (same WGSL, same drivers)    | Same                                                            | Same                                                                  | Same or worse (extra generic passes)                                                                |
| Per-frame submit (CPU)        | Good if batched                   | Good                                                            | Every WebGPU call through JS glue—parity or slightly worse (inferred) | three.js WebGPURenderer CPU issues on many meshes (20k meshes: WebGL 60 fps vs WebGPU 15 fps, r183) |
| CPU-heavy work (gen, physics) | JIT, GC pauses                    | Best: SIMD + threads, no GC                                     | Same as (2), Bevy web mostly single-threaded                          | JS or engine wasm physics                                                                           |
| Load                          | Smallest                          | +100 KB–1 MB per module (est.)                                  | Bevy ~13 MB raw / 4 MB compressed (2023)                              | 1–2 MB JS                                                                                           |
| Dev velocity                  | Highest (~85k lines in place)     | Medium: two languages, extra build                              | Low: rewrite                                                          | Medium: fight engine abstractions                                                                   |
| Debug                         | Best (DevTools, WebGPU Inspector) | Weaker DWARF in wasm                                            | Weakest in browser                                                    | Good                                                                                                |
| Agent friendliness            | High: one language, fast feedback | Mid–high: Rust errors guide agents, slow builds, dual toolchain | Mid: Bevy API moves faster than training data                         | High for three.js; TSL/WebGPU newer                                                                 |
| Risk                          | Low                               | Low–medium: boundary churn hurts                                | High                                                                  | Medium: less control, perf regression                                                               |

## Evidence highlights

- **JS ↔ wasm boundary cost is real.** Multiple 2025–26 writeups on one case: Rust/wasm parser 2–4× slower than TS—copy/serialize at the boundary (exact numbers vary; direction matters). Consensus: wasm fits **large, self-contained, infrequent** work; many small calls lose. A Go WebGPU binding found each JS call ~10× the underlying WebGPU call—moved to one cross per submit.
- **WebGPU call cost is language-agnostic**: native Dawn/wgpu ~24–71 µs per op, browser adds IPC. Firefox once had `writeBuffer` 41.7 ms of 283 ms/frame. **Call count beats language.**
- **wasm features**: SIMD, threads everywhere (threads need COOP/COEP); Memory64 Chrome 133 / Firefox 134, not Safari.
- **multi-draw-indirect** only behind Chrome dev flag (131+), not standardized—don’t rely.
- **Industry**: Figma C++/Emscripten renderer → WebGPU shows “native core + wasm” at scale; motive was shared code with native. Unity 6.1+ WebGPU still experimental—no async compute or real-time GI on web.

## Conclusion: choose (2), phased

**120 FPS means ≤8.3 ms/frame.** That comes from **fewer API calls and more GPU work**, not a language swap.
Rewriting in Bevy drops ~85k lines, adds 4 MB+ download, single-threaded web render, volatile API—and GPU does not get faster.

| Phase        | Work                                                                                                                                                                                                                                                                                                | Language             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 0            | Measure: per-pass GPU time, CPU frame split, draws / setBindGroup / writeBuffer per frame                                                                                                                                                                                                           | TS                   |
| 1            | WebGPU optimizations: render bundles for static geo, one big storage `writeBuffer`/frame, sort pipeline → material, compute frustum + Hi-Z → indirect args, skinning/particles in compute, sim in Worker / OffscreenCanvas                                                                          | TS + WGSL            |
| 2            | Move proven CPU hotspots to Rust/wasm: procedural mesh/texture at load, physics (e.g. rapier), pathfinding. SIMD + threads, coarse boundary (SharedArrayBuffer for verts/transforms, one cross per frame/task, no JSON). Per-frame parallel work (noise, cull, particles) in WGSL compute, not wasm | Rust (small modules) |
| 3 (optional) | Full renderer in Rust (Figma style) only if shipping native desktop from same code—product call, not perf lever                                                                                                                                                                                     | —                    |

For agents: TS stays primary; Rust only in small modules with clear boundaries, tests, and benchmarks—one module per change.

## Future ecosystem: bet on standards, swap what churns

Long term, best bet is **standards that persist** and **clear boundaries** around what changes.

Durable:

| Layer      | Bet                        | Why                                                                                      |
| ---------- | -------------------------- | ---------------------------------------------------------------------------------------- |
| GPU API    | WebGPU                     | W3C; all major browsers; Dawn (Chrome) and wgpu (Firefox, Deno, Bevy) run natively too   |
| Shaders    | WGSL                       | Web + native; naga/tint validate/translate; best asset to carry when upper layers change |
| Assets     | glTF, KTX2 (maybe OpenUSD) | Industry interchange                                                                     |
| CPU target | wasm                       | SIMD/threads common; Memory64, JSPI, components landing (Safari lags parts)              |

WebGPU additions (bindless, multi-draw-indirect, possible mesh shaders) extend the same API—today’s code isn’t obsolete (timelines uncertain).

Volatile: engines (Bevy pre-1.0 breaking often; three.js WebGPU/TSL still new) and languages. Agents make rewrites cheaper—**module boundaries and data formats** matter more than language lock-in.

Layered choices:

| Layer                           | Choice                                            | Notes                                                                            |
| ------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------- |
| ① Shaders & GPU resources       | WGSL files + compile tests                        | Write once, run anywhere                                                         |
| ② Renderer                      | TS + WebGPU now; Rust + wgpu for native port      | Near-identical API; WGSL moves as-is                                             |
| ③ Render data interface         | Flat render list + buffers (`gpu/render-list.ts`) | Renderer reads “what to draw this frame”, not scene graph—Bevy extract same idea |
| ④ Sim, physics, procedural gen  | TS first; Rust/wasm modules for measured hotspots | Array data, shared memory, one boundary cross/frame                              |
| ⑤ Gameplay, UI, load scheduling | TS                                                | Fast iteration, best browser/agent tooling                                       |

Layers swap independently. Example: [Tachyon Sprint](https://satyam-fp.github.io/race/v2/) Bevy 0.20 + wgpu + rapier wasm (42 MB wasm uncompressed, 6.15 MB wire, single-thread, no mobile)—engine owns ①②④, JS UI—same layering, engine bundled.

Cordon order: ③ render data interface (**done**: `render-list-interface`, `gpu-spec-tags`, `frame-input-data`, `render-list-ids`; renderer gets ids + data per frame) → ① WGSL files + validation (**done**, docs/design-notes.md) → measure/optimize per performance roadmap → Rust/wasm for CPU hotspots → evaluate moving ② to Rust when native ship or Bevy 1.0 stable; other layers unchanged.

## Sources

- https://arxiv.org/html/2604.02344v1
- https://pkg.go.dev/github.com/go-gfx/webgpu
- https://bugzilla.mozilla.org/show_bug.cgi?id=1968102
- https://web.dev/blog/webgpu-supported-major-browsers
- https://spidermonkey.dev/blog/2025/01/15/is-memory64-actually-worth-using.html
- https://developer.chrome.com/blog/new-in-webgpu-131
- https://bevy.org/news/bevy-webgpu/
- https://bevy-cheatbook.github.io/platforms/wasm/size-opt.html
- https://discourse.threejs.org/t/webgpurenderer-2x-slower-cpu-and-5-10x-slower-first-frame-than-webglrenderer-on-many-mesh-scenes-r183-same-on-both-backends/91904
- https://www.figma.com/blog/figma-rendering-powered-by-webgpu/
- https://docs.unity3d.com/Manual/WebGPU-limitations.html
- https://developer.mozilla.org/en-US/docs/Web/API/GPURenderBundle
