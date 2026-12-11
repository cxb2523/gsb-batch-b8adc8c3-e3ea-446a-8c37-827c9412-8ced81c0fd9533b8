/**
 * Procedural material baking (WebGPU port of materials/index.ts bakeTextureSet):
 * surface shader → 3 rgba8 scratch targets (albedo / ORM / height) → resolve to sRGB albedo, ORM, normal with mips.
 */

import { BAKE_COPY_SHADER, BAKE_NORMAL_SHADER, bakeSurfaceShader } from './bake-shaders';
import type { TextureStore } from './textures';

export type BakeRequest = {
  surface: string;
  /** stamp.p, up to 4 parameters */
  p: readonly number[];
  seed: number;
  size: number;
  bump: number;
  tile: readonly [number, number];
};
export type BakedSet = { albedo: GPUTexture; orm: GPUTexture; normal: GPUTexture };

const SCRATCH_FORMAT: GPUTextureFormat = 'rgba8unorm';

export type Baker = { bake(req: BakeRequest): BakedSet; dispose(): void };

export const createBaker = (device: GPUDevice, textures: TextureStore): Baker => {
  const surfacePipelines = new Map<string, GPURenderPipeline>();
  const blitPipelines = new Map<string, GPURenderPipeline>();
  const scratch = new Map<number, GPUTexture[]>();
  // Scratch targets only used during baking (bursts at startup/warmup): release after 4 s idle, not for whole session
  const SCRATCH_IDLE_MS = 4000;
  let scratchTimer: ReturnType<typeof setTimeout> | undefined;
  const releaseScratchLater = (): void => {
    clearTimeout(scratchTimer);
    scratchTimer = setTimeout(() => {
      for (const set of scratch.values()) for (const t of set) t.destroy();
      scratch.clear();
    }, SCRATCH_IDLE_MS);
  };
  // Same as GL scratch NearestFilter + RepeatWrapping (Sobel neighbors wrap)
  const nearestRepeat = device.createSampler({
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    magFilter: 'nearest',
    minFilter: 'nearest',
  });
  const copyModule = device.createShaderModule({ code: BAKE_COPY_SHADER });
  const normalModule = device.createShaderModule({ code: BAKE_NORMAL_SHADER });

  const surfacePipeline = (surface: string): GPURenderPipeline => {
    let p = surfacePipelines.get(surface);
    if (!p) {
      const module = device.createShaderModule({ code: bakeSurfaceShader(surface) });
      p = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs_main' },
        fragment: {
          module,
          entryPoint: 'fs_main',
          targets: [
            { format: SCRATCH_FORMAT },
            { format: SCRATCH_FORMAT },
            { format: SCRATCH_FORMAT },
          ],
        },
        primitive: { topology: 'triangle-list' },
      });
      surfacePipelines.set(surface, p);
    }
    return p;
  };
  const blitPipeline = (kind: 'copy' | 'normal', format: GPUTextureFormat): GPURenderPipeline => {
    const key = `${kind}|${format}`;
    let p = blitPipelines.get(key);
    if (!p) {
      const module = kind === 'copy' ? copyModule : normalModule;
      p = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs_main' },
        fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      blitPipelines.set(key, p);
    }
    return p;
  };
  const scratchFor = (size: number): GPUTexture[] => {
    let s = scratch.get(size);
    if (!s) {
      s = [0, 1, 2].map(() =>
        device.createTexture({
          size: [size, size],
          format: SCRATCH_FORMAT,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }),
      );
      scratch.set(size, s);
    }
    return s;
  };
  const target = (size: number, format: GPUTextureFormat): GPUTexture =>
    device.createTexture({
      size: [size, size],
      format,
      mipLevelCount: Math.floor(Math.log2(size)) + 1,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  const uniformBuffer = (data: Float32Array): GPUBuffer => {
    const b = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, data as unknown as GPUAllowSharedBufferSource);
    return b;
  };

  return {
    bake(req) {
      const size = Math.max(4, Math.round(req.size));
      const pipeline = surfacePipeline(req.surface);
      const [s0, s1, s2] = scratchFor(size) as [GPUTexture, GPUTexture, GPUTexture];
      const enc = device.createCommandEncoder();
      // BakeUniforms: uP vec4 @0, uSeed @16, uTexel @20 (32 bytes)
      const surfU = uniformBuffer(
        new Float32Array([
          req.p[0] ?? 0,
          req.p[1] ?? 0,
          req.p[2] ?? 0,
          req.p[3] ?? 0,
          req.seed,
          1 / size,
          0,
          0,
        ]),
      );
      const pass = enc.beginRenderPass({
        colorAttachments: [s0, s1, s2].map((t) => ({
          view: t.createView(),
          loadOp: 'clear' as const,
          storeOp: 'store' as const,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        })),
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: surfU } }],
        }),
      );
      pass.draw(3);
      pass.end();

      const albedo = target(size, 'rgba8unorm-srgb');
      const orm = target(size, 'rgba8unorm');
      const normal = target(size, 'rgba8unorm');
      const kx = (req.bump * 0.001 * size) / (req.tile[0] || 1);
      const ky = (req.bump * 0.001 * size) / (req.tile[1] || 1);
      const blits: Array<[GPUTexture, GPUTexture, 'copy' | 'normal', Float32Array]> = [
        // BlitUniforms: uK vec2 @0, uTexel @8, uSq @12 (16 bytes); albedo square-restore when uSq=1
        [s0, albedo, 'copy', new Float32Array([0, 0, 1 / size, 1])],
        [s1, orm, 'copy', new Float32Array([0, 0, 1 / size, 0])],
        [s2, normal, 'normal', new Float32Array([kx, ky, 1 / size, 0])],
      ];
      const buffers = [surfU];
      for (const [src, dst, kind, u] of blits) {
        const p = blitPipeline(kind, dst.format);
        const ub = uniformBuffer(u);
        buffers.push(ub);
        const bp = enc.beginRenderPass({
          colorAttachments: [
            {
              view: dst.createView({ baseMipLevel: 0, mipLevelCount: 1 }),
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        });
        bp.setPipeline(p);
        bp.setBindGroup(
          0,
          device.createBindGroup({
            layout: p.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: ub } },
              { binding: 1, resource: src.createView() },
              { binding: 2, resource: nearestRepeat },
            ],
          }),
        );
        bp.draw(3);
        bp.end();
      }
      for (const t of [albedo, orm, normal]) textures.generateMips(t, enc);
      device.queue.submit([enc.finish()]);
      for (const b of buffers) b.destroy();
      releaseScratchLater();
      return { albedo, orm, normal };
    },
    dispose() {
      clearTimeout(scratchTimer);
      scratchTimer = undefined;
      for (const set of scratch.values()) for (const t of set) t.destroy();
      scratch.clear();
    },
  };
};
