/** Shared type aliases for lightweight scene-graph and material stubs. */

export type AttributeGPUType = number | 1013 | 1015;
export type EulerOrder = string;
export type MagnificationTextureFilter = number;
export type MinificationTextureFilter = number;
export type TextureDataType = number;
export type PixelFormat = number;
export type Wrapping = number;
export type Side = number;
export type Blending = number;
export type ColorSpace = string;
export type RenderTargetOptions = Record<string, unknown>;

export type WebGLProgramParametersWithUniforms = {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: any }>;
  defines?: Record<string, unknown>;
};

/** Writable buffer backing — kept broad so callers can mutate / pass arrays. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TypedArrayWritable = any;
