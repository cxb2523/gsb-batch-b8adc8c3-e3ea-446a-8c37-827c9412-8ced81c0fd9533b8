// A small, dependency-free mock of the WebGPU surface web/src/gpu.js uses, plus a builder for the shared-memory frame record
// (runtime/native_web.h). It lets the renderer's lifecycle be exercised under `node --test` without a browser or the game module:
// settings switches, resize-independent canvas, repeated rounds, async depth readback and stop/dispose restart.
//
// Run:  node --test tests/gpu_lifecycle.test.mjs
import { pathToFileURL } from 'node:url';

export const REPO_ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/\/$/, '');
export const gpuModuleUrl = pathToFileURL(`${REPO_ROOT}/web/src/gpu.js`).href;

// Real WebGPU enum values (the renderer references the globals by name).
export function installGpuGlobals() {
  globalThis.GPUTextureUsage = { COPY_SRC: 0x01, COPY_DST: 0x02, TEXTURE_BINDING: 0x04, STORAGE_BINDING: 0x08, RENDER_ATTACHMENT: 0x10 };
  globalThis.GPUBufferUsage = { MAP_READ: 0x0001, MAP_WRITE: 0x0002, COPY_SRC: 0x0004, COPY_DST: 0x0008, INDEX: 0x0010, VERTEX: 0x0020, UNIFORM: 0x0040, STORAGE: 0x0080 };
  globalThis.GPUMapMode = { READ: 1, WRITE: 2 };
  globalThis.GPUColorWrite = { RED: 1, GREEN: 2, BLUE: 4, ALPHA: 8, ALL: 15 };
  globalThis.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.fetch = async () => ({ text: async () => '// mock wgsl' });
}

export const GPU_MAGIC = 0x46325048;
export const C = { magic: 0, version: 1, size: 2, state: 3, frame: 4, attached: 5, framesDone: 6, features: 7, saved: 8, depthSeq: 9,
  depthBuf: 10, depthCap: 11, depthFrame: 12, errors: 13, wframeSize: 14, wdrawSize: 15, wuploadSize: 16, wfxSize: 17 };
export const F = { magic: 0, seq: 1, number: 2, vertices: 3, vertexCount: 4, indices: 5, indexCount: 6, draws: 7, drawCount: 8, lights: 9,
  lightCount: 10, fx: 11, fxCount: 12, uploads: 13, uploadCount: 14, freed: 15, freedCount: 16, wide: 17, envLinear: 18, roadSpecular: 19,
  envOverride: 20, roadMode: 21, envMode: 22, samples: 23, backSamples: 24, depthRects: 25, depthRectCount: 26, narrow: 27, scale: 28,
  brightness: 29, contrast: 30, gamma: 31, aaMode: 32, aaLevel: 33, smooth: 34, showFps: 35, reflections: 36, fresh: 37, freshCount: 38,
  freshRuns: 39, freshRunCount: 40, dynBase: 41 };
export const D = { first: 16, count: 17, tex: 18, rt: 19, bits: 20, blend: 21, blendFix: 22, scrollS: 23, scrollT: 24, texMode: 25, snapX: 26,
  snapY: 27, view: 28, tfx: 32, lodL: 33, target: 34, flags: 35, light: 36 };
export const WFRAME_SIZE = 176, WDRAW_SIZE = 160, WUPLOAD_SIZE = 48, WFX_SIZE = 1056;
export const RT_MIRROR = 7, RT_PREVIOUS = 100;

export const flush = (ticks = 8) => new Promise(res => { let i = 0; const t = () => { if (++i >= ticks) res(); else setImmediate(t); }; setImmediate(t); });

let mockId = 0;
export class MockTexture {
  constructor(device, desc) {
    this.id = ++mockId; this.device = device; this.desc = desc;
    this.width = desc.size[0]; this.height = desc.size[1];
    this.format = desc.format; this.mipLevelCount = desc.mipLevelCount || 1;
    this.destroyed = false; this.views = [];
    device.live.texture++; device.total.texture++;
  }
  createView(desc = {}) { const v = { texture: this, desc, id: ++mockId }; this.views.push(v); return v; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.device.live.texture--; this.device.totalDestroyed.texture++; }
}
export class MockBuffer {
  constructor(device, desc) {
    this.id = ++mockId; this.device = device; this.size = desc.size; this.usage = desc.usage; this.label = desc.label;
    this.destroyed = false;
    this.backing = (desc.usage & GPUMapMode.READ) ? new ArrayBuffer(desc.size) : null;
    device.live.buffer++; device.total.buffer++;
  }
  mapAsync() { return this.device.mapAsync(this); }
  getMappedRange() { if (!this.backing) this.backing = new ArrayBuffer(this.size); return this.backing; }
  unmap() {}
  destroy() { if (this.destroyed) return; this.destroyed = true; this.device.live.buffer--; this.device.totalDestroyed.buffer++; }
}
export class MockBindGroup { constructor(desc) { this.desc = desc; this.entries = desc.entries; this.id = ++mockId; } }
class MockPass {
  constructor(enc, desc, kind) { this.enc = enc; this.desc = desc; this.kind = kind; this.binds = []; this.cmds = []; enc.events.push({ op: 'pass-begin', kind }); }
  setPipeline(p) { this.cmds.push(['pipeline', p]); }
  setBindGroup(slot, g) { this.binds.push({ slot, g }); this.cmds.push(['bind', slot, g]); }
  setViewport() { this.cmds.push(['viewport', [...arguments]]); }
  setScissorRect() { this.cmds.push(['scissor', [...arguments]]); }
  setVertexBuffer() {} setIndexBuffer() {}
  draw(...a) { this.cmds.push(['draw', a]); }
  drawIndexed(...a) { this.cmds.push(['drawIndexed', a]); }
  end() { this.enc.events.push({ op: 'pass-end', kind: this.kind }); }
}
class MockComputePass {
  constructor(enc) { this.enc = enc; this.binds = []; enc.events.push({ op: 'compute-begin' }); }
  setPipeline() {} setBindGroup(slot, g) { this.binds.push({ slot, g }); }
  dispatchWorkgroups(...a) { this.enc.events.push({ op: 'dispatch', args: a }); }
  end() { this.enc.events.push({ op: 'compute-end' }); }
}
export class MockEncoder {
  constructor(device) { this.device = device; this.events = []; this.passes = []; }
  beginRenderPass(desc) {
    const view = desc.colorAttachments?.[0]?.view;
    const kind = view?.texture ? `rt:${view.texture.width}x${view.texture.height}` : 'rt:?';
    const p = new MockPass(this, desc, kind); this.passes.push(p); return p;
  }
  beginComputePass() { const p = new MockComputePass(this); this.passes.push(p); return p; }
  copyTextureToTexture(a, b, size) { this.events.push({ op: 'copy-tex', src: a.texture, dst: b.texture, size }); }
  copyBufferToBuffer(a, o, b, n) { this.events.push({ op: 'copy-buf', src: a, dst: b, offset: o, size: n }); }
  finish() { return { events: this.events, passes: this.passes }; }
}

export function makeMockDevice() {
  const device = {
    live: { texture: 0, buffer: 0, group: 0 }, total: { texture: 0, buffer: 0, group: 0 }, totalDestroyed: { texture: 0, buffer: 0 },
    bindGroups: [], submitted: 0, destroyed: false,
    lost: new Promise(() => {}),
    addEventListener() {},
    mapAsync() { return Promise.resolve(); },
    createShaderModule() { return { getCompilationInfo: async () => ({ messages: [] }) }; },
    createBindGroupLayout(d) { return { __layout: true, d }; },
    createPipelineLayout(d) { return { __pl: true, d }; },
    createRenderPipeline(d) { return { __pipe: true, d }; },
    createRenderPipelineAsync(d) { return Promise.resolve({ __pipeAsync: true, d }); },
    createComputePipeline(d) { return { __computePipe: true, d }; },
    createSampler(d) { return { __sampler: true, d }; },
    createTexture(d) { return new MockTexture(this, d); },
    createBuffer(d) { return new MockBuffer(this, d); },
    createBindGroup(d) { const g = new MockBindGroup(d); this.bindGroups.push(g); this.live.group++; this.total.group++; return g; },
    createCommandEncoder() { return new MockEncoder(this); },
    queue: null,
    destroy() { this.destroyed = true; },
  };
  device.queue = {
    writes: [], submits: [],
    writeTexture(dst) { this.writes.push({ kind: 'tex', dst: dst.texture }); },
    writeBuffer(buf, off, data, doff, size) { this.writes.push({ kind: 'buf', buf, off, size }); },
    submit(cmds) { this.submits.push(cmds); device.submitted++; },
    onSubmittedWorkDone() { return Promise.resolve(); },
  };
  return device;
}

export function installNavigator(device) {
  const gpu = {
    requestAdapter: async () => ({
      features: new Set(['depth-clip-control']),
      limits: { maxStorageBufferBindingSize: 256 << 20, maxBufferSize: 512 << 20 },
      info: { vendor: 'mock', architecture: 'mock' },
      requestDevice: async () => device,
    }),
    getPreferredCanvasFormat: () => 'rgba8unorm',
  };
  try { Object.defineProperty(globalThis, 'navigator', { value: { gpu }, configurable: true }); }
  catch { globalThis.navigator = { gpu }; }
}

export const REG = { ctl: 0, frame: 0x100000, draws: 0x200000, fx: 0x300000, samples: 0x400000, back: 0x410000,
  depthRects: 0x500000, uploadData: 0x600000, verts: 0x700000, indices: 0x710000, lights: 0x720000, fresh: 0x730000,
  freshRuns: 0x740000, depthDst: 0x800000, uploads: 0x900000 };

export class MemEnv {
  constructor() {
    this.buf = new SharedArrayBuffer(16 * 1024 * 1024);
    this.u32 = new Uint32Array(this.buf); this.i32 = new Int32Array(this.buf); this.f32 = new Float32Array(this.buf); this.u8 = new Uint8Array(this.buf);
    const u = this.u32, b = 0;
    u[b + C.magic] = GPU_MAGIC; u[b + C.version] = 1; u[b + C.size] = 176;
    u[b + C.state] = 0; u[b + C.frame] = REG.frame;
    u[b + C.wframeSize] = WFRAME_SIZE; u[b + C.wdrawSize] = WDRAW_SIZE; u[b + C.wuploadSize] = WUPLOAD_SIZE; u[b + C.wfxSize] = WFX_SIZE;
    u[b + C.depthBuf] = REG.depthDst; u[b + C.depthCap] = 1 << 20;
    for (let i = 0; i < 16; i++) { this.u8[REG.uploadData + i * 4] = 10 + i; this.u8[REG.uploadData + i * 4 + 3] = 255; }
    this.i32[REG.depthRects / 4 + 0] = 16; this.i32[REG.depthRects / 4 + 1] = 16;
    this.i32[REG.depthRects / 4 + 2] = 16; this.i32[REG.depthRects / 4 + 3] = 16;
    const up = REG.uploads / 4;
    u[up + 0] = 1; u[up + 1] = 4; u[up + 2] = 4; u[up + 3] = 1; u[up + 4] = REG.uploadData; u[up + 5] = 16;
  }
  depthSeq() { return Atomics.load(this.i32, C.depthSeq); }
  depthHeader() { const b = REG.depthDst / 4; return { n: this.u32[b], rects: [0, 1, 2, 3].map(k => this.u32[b + 1 + k]) }; }
}

function writeDraw(env, i, { target, rt = -1, tex = 0, count = 3, first = 0, bits = 0, blend = 0, light = -1, flags = 0, view = null }) {
  const db = REG.draws / 4 + i * (WDRAW_SIZE / 4);
  const u = env.u32, ii = env.i32, ff = env.f32;
  u[db + D.first] = first; u[db + D.count] = count; u[db + D.tex] = tex;
  ii[db + D.rt] = rt; u[db + D.bits] = bits; u[db + D.blend] = blend;
  ff[db + D.blendFix] = 0; ff[db + D.scrollS] = 0; ff[db + D.scrollT] = 0;
  u[db + D.texMode] = 0; ff[db + D.snapX] = 0; ff[db + D.snapY] = 0;
  for (let k = 0; k < 4; k++) ff[db + D.view + k] = view ? view[k] : 0;
  u[db + D.tfx] = 0; u[db + D.lodL] = 0; u[db + D.target] = target; u[db + D.flags] = flags;
  ii[db + D.light] = light;
}

let frameNumber = 0;
export function writeFrame(env, { scale = 2, reflections = 0, narrow = 1, draws, depth = 1, uploads = 1, smooth = 1, wide = 1,
  roadSpecular = 0, envOverride = 0 }) {
  const fb = REG.frame / 4, u = env.u32, f = env.f32;
  frameNumber++;
  u[fb + F.magic] = GPU_MAGIC; u[fb + F.seq] = frameNumber; u[fb + F.number] = frameNumber;
  u[fb + F.vertices] = REG.verts; u[fb + F.vertexCount] = 0;
  u[fb + F.indices] = REG.indices; u[fb + F.indexCount] = 0;
  u[fb + F.draws] = REG.draws; u[fb + F.drawCount] = draws.length;
  u[fb + F.lights] = REG.lights; u[fb + F.lightCount] = 0;
  u[fb + F.fx] = REG.fx; u[fb + F.fxCount] = 0;
  u[fb + F.uploads] = REG.uploads; u[fb + F.uploadCount] = uploads;
  u[fb + F.freed] = 0; u[fb + F.freedCount] = 0;
  u[fb + F.wide] = wide; u[fb + F.envLinear] = 0;
  u[fb + F.roadSpecular] = roadSpecular; u[fb + F.envOverride] = envOverride; u[fb + F.roadMode] = 0; u[fb + F.envMode] = 0;
  u[fb + F.samples] = REG.samples; u[fb + F.backSamples] = REG.back;
  u[fb + F.depthRects] = REG.depthRects; u[fb + F.depthRectCount] = depth;
  f[fb + F.narrow] = narrow;
  u[fb + F.scale] = scale;
  u[fb + F.brightness] = 0; u[fb + F.contrast] = 100; u[fb + F.gamma] = 100;
  u[fb + F.aaMode] = 0; u[fb + F.aaLevel] = 0; u[fb + F.smooth] = smooth; u[fb + F.showFps] = 0; u[fb + F.reflections] = reflections;
  u[fb + F.fresh] = REG.fresh; u[fb + F.freshCount] = 0; u[fb + F.freshRuns] = REG.freshRuns; u[fb + F.freshRunCount] = 0; u[fb + F.dynBase] = 0;
  draws.forEach((d, i) => writeDraw(env, i, d));
  return REG.frame;
}

export function makeCanvas(device, cw = 1280, ch = 800) {
  const ctx = {
    configure() {},
    unconfigure() { if (this._tex) { this._tex.destroy(); this._tex = null; } },
    _tex: null,
    getCurrentTexture() {
      const w = canvas.width, h = canvas.height;
      if (!this._tex || this._tex.width !== w || this._tex.height !== h) {
        if (this._tex) this._tex.destroy();
        this._tex = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 0x10 | 0x04 });
      }
      return this._tex;
    },
  };
  const canvas = { width: cw, height: ch, clientWidth: cw, clientHeight: ch, getContext: () => ctx };
  return canvas;
}

export async function makeRenderer(env, device, canvas) {
  installGpuGlobals();
  installNavigator(device);
  const hud = { textContent: '' };
  const logs = [];
  const { Renderer } = await import(gpuModuleUrl);
  const r = new Renderer({ buffer: env.buf }, 0, canvas, hud, (s) => logs.push(s));
  r.logs = logs;
  await r.init();
  return r;
}

export const standardDraws = [
  { target: 7 },                                   // the mirror camera pass
  { target: 8 },                                   // one car-round view -> the sphere fold
  { target: 1, rt: RT_MIRROR },                    // the picture reads the mirror
  { target: 1, rt: RT_PREVIOUS },                    // DisplayBlendPrevious
  { target: 1, tex: 0, rt: -1 },                    // untextured -> the white texel group
  { target: 1, tex: 1 },                           // a decoded game texture id 1
];

// every bind group used by an encoder references live (not destroyed) textures/buffers
export function assertEncoderUsesLiveResources(assert, enc) {
  for (const p of enc.passes) {
    for (const b of p.binds) {
      for (const e of b.g.entries) {
        const res = e.resource;
        if (res?.texture) assert.ok(!res.texture.destroyed, `bound texture ${res.texture.id} was destroyed`);
        if (res && typeof res.destroyed === 'boolean') assert.ok(!res.destroyed, 'bound buffer was destroyed');
      }
    }
  }
}
