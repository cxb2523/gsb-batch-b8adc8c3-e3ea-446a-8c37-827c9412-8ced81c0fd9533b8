/**
 * Custom material bridge: game materials with custom shading (WebGL era used ShaderMaterial /
 * onBeforeCompile patches for rain, splashes, particles, blinking lamps, seabirds, sea surface, wet ground).
 * Each has a WGSL spec (which material uses which spec is resolved in render/extract.ts). Uniforms are read
 * per frame by name from material.uniforms (or userData.shaderUniforms); packing layout matches the WGSL
 * struct from customHeader, from a single generated list.
 */

export type UniformType = 'f32' | 'vec2' | 'vec3' | 'vec4' | 'mat4' | `vec4x${number}`;
export type AttributeFormat = 'float32' | 'float32x2' | 'float32x3' | 'float32x4';

export type CustomSpec = {
  key: string;
  /** Uniform name and type; arrays use vec4xN (vec3 arrays stored as vec4, shader uses .xyz). */
  uniforms: ReadonlyArray<readonly [string, UniformType]>;
  /** Uniform names that hold textures; each gets a sampler <name>Samp built from that texture's wrap / anisotropy (three sampling state). */
  textures: ReadonlyArray<string>;
  /** Extra vertex / instance attributes at locations 4, 5, … (instanced or not depends on geometry attributes). */
  attributes: ReadonlyArray<readonly [string, AttributeFormat]>;
  /** Fragment and vertex entry points (vs_main / fs_main); may use everything declared in SCENE_LIGHTING_WGSL and customHeader. */
  code: string;
  /** Shadows: default cast none, receive none (these are translucent or emissive); wet ground / sea receive shadows in-shader. */
};

const typeSize = (t: UniformType): number => {
  switch (t) {
    case 'f32':
      return 4;
    case 'vec2':
      return 8;
    case 'vec3':
      return 12;
    case 'vec4':
      return 16;
    case 'mat4':
      return 64;
    default:
      return 16 * Number(t.slice(5));
  }
};
const wgslType = (t: UniformType): string =>
  t === 'f32'
    ? 'f32'
    : t === 'vec2'
      ? 'vec2f'
      : t === 'vec3'
        ? 'vec3f'
        : t === 'vec4'
          ? 'vec4f'
          : t === 'mat4'
            ? 'mat4x4f'
            : `array<vec4f, ${Number(t.slice(5))}>`;

/** 16-byte alignment per member: byte offsets and total size. */
export const uniformLayout = (
  uniforms: CustomSpec['uniforms'],
): { offsets: number[]; size: number } => {
  const offsets: number[] = [];
  let o = 0;
  for (const [, t] of uniforms) {
    o = Math.ceil(o / 16) * 16;
    offsets.push(o);
    o += typeSize(t);
  }
  return { offsets, size: Math.max(16, Math.ceil(o / 16) * 16) };
};

/** Full shader for a custom material: shared lighting + spec-generated uniform / texture decls + spec WGSL. */
export const customShaderSource = (spec: CustomSpec, lighting: string): string =>
  `${lighting}\n${customHeader(spec)}\n${spec.code}`;

/** Group 2: binding 0 uniform; each texture uses two bindings (texture, its <name>Samp sampler). */
export const customHeader = (spec: CustomSpec): string => {
  const members = spec.uniforms.map(([n, t]) => `  @align(16) ${n}: ${wgslType(t)},`).join('\n');
  const tex = spec.textures
    .map(
      (n, i) =>
        `@group(2) @binding(${1 + i * 2}) var ${n}: texture_2d<f32>;\n@group(2) @binding(${2 + i * 2}) var ${n}Samp: sampler;`,
    )
    .join('\n');
  return `struct CU {\n${members || '  @align(16) _pad: f32,'}\n};
@group(2) @binding(0) var<uniform> cu: CU;
${tex}
`;
};

type Value =
  | number
  | {
      x?: number;
      y?: number;
      z?: number;
      w?: number;
      r?: number;
      g?: number;
      b?: number;
      elements?: ArrayLike<number>;
    };
const writeValue = (out: Float32Array, at: number, t: UniformType, v: unknown): void => {
  if (v === undefined || v === null) return;
  if (t === 'f32') {
    out[at] = Number(v) || 0;
    return;
  }
  if (t === 'mat4') {
    const e = (v as { elements?: ArrayLike<number> }).elements;
    if (e) out.set(Array.from(e, Number), at);
    return;
  }
  if (t.startsWith('vec4x')) {
    const arr = v as unknown[];
    arr.forEach((item, i) => writeValue(out, at + i * 4, 'vec4', item));
    return;
  }
  const o = v as Exclude<Value, number>;
  const comps = [o.x ?? o.r ?? 0, o.y ?? o.g ?? 0, o.z ?? o.b ?? 0, o.w ?? 0];
  const n = t === 'vec2' ? 2 : t === 'vec3' ? 3 : 4;
  for (let i = 0; i < n; i += 1) out[at + i] = comps[i] as number;
};

export type UniformSource = Record<string, { value: unknown } | undefined>;

export const packUniforms = (spec: CustomSpec, src: UniformSource, out: Float32Array): void => {
  const { offsets } = uniformLayout(spec.uniforms);
  out.fill(0);
  spec.uniforms.forEach(([name, t], i) =>
    writeValue(out, (offsets[i] as number) / 4, t, src[name]?.value),
  );
};
