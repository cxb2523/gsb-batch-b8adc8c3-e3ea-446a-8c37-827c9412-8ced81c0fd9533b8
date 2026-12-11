import { Color, Euler, Matrix4, Quaternion, Vector2, Vector3, Vector4 } from './vector';
import type { Blending, Side, WebGLProgramParametersWithUniforms } from './stub-types';
import type { Texture } from './textures';

export class Material {
  name = '';
  uuid = Math.random().toString(36).slice(2);
  type = 'Material';
  readonly isMaterial = true;
  transparent = false;
  opacity = 1;
  alphaTest = 0;
  alphaHash = false;
  depthTest = true;
  depthWrite = true;
  depthFunc = 1;
  colorWrite = true;
  side: Side = 0;
  toneMapped = true;
  fog = true;
  vertexColors = false;
  blending: Blending = 1;
  blendSrc: number = 204;
  blendDst: number = 205;
  blendEquation: number = 100;
  blendSrcAlpha: number | null = null;
  blendDstAlpha: number | null = null;
  blendEquationAlpha: number | null = null;
  premultipliedAlpha = false;
  dithering = false;
  flatShading = false;
  wireframe = false;
  wireframeLinewidth = 1;
  visible = true;
  forceSinglePass = false;
  needsUpdate = false;
  userData: Record<string, any> = {};
  map: Texture | null = null;
  alphaMap: Texture | null = null;
  envMap: Texture | null = null;
  lightMap: Texture | null = null;
  aoMap: Texture | null = null;
  bumpMap: Texture | null = null;
  normalMap: Texture | null = null;
  displacementMap: Texture | null = null;
  roughnessMap: Texture | null = null;
  metalnessMap: Texture | null = null;
  emissiveMap: Texture | null = null;
  specularMap: Texture | null = null;
  defines: Record<string, any> = {};
  uniforms: Record<string, { value: any }> = {};
  onBeforeCompile?: (parameters: WebGLProgramParametersWithUniforms, renderer?: unknown) => void;
  customProgramCacheKey?: () => string;
  onBeforeRender?: (...args: any[]) => void;

  dispose(): void {}
  /** Deep-copy value fields and uniforms (three Material.clone / cloneUniforms); textures etc. still shared. */
  clone(): this {
    return (Object.create(Object.getPrototypeOf(this)) as this).copy(this);
  }
  copy(source: Material): this {
    for (const [k, v] of Object.entries(source)) {
      (this as Record<string, unknown>)[k] = cloneMaterialValue(v);
    }
    this.uniforms = cloneUniforms(source.uniforms);
    this.defines = { ...source.defines };
    this.userData = JSON.parse(JSON.stringify(source.userData));
    if (this !== source) {
      this.uuid = Math.random().toString(36).slice(2);
    }
    return this;
  }
  setValues(values: Record<string, unknown>): void {
    Object.assign(this, values);
  }
}

const cloneMaterialValue = (v: unknown): unknown => {
  if (
    v instanceof Color ||
    v instanceof Vector2 ||
    v instanceof Vector3 ||
    v instanceof Vector4 ||
    v instanceof Matrix4 ||
    v instanceof Quaternion ||
    v instanceof Euler
  ) {
    return v.clone();
  }
  return v;
};

/** three cloneUniforms: clone value types, shallow-copy arrays, share textures/render targets. */
const cloneUniforms = (src: Record<string, { value: any }>): Record<string, { value: any }> => {
  const out: Record<string, { value: any }> = {};
  for (const [k, u] of Object.entries(src ?? {})) {
    const v = u?.value;
    out[k] = { ...u, value: Array.isArray(v) ? v.map(cloneMaterialValue) : cloneMaterialValue(v) };
  }
  return out;
};

export class MeshBasicMaterial extends Material {
  override type = 'MeshBasicMaterial';
  readonly isMeshBasicMaterial = true;
  color = new Color(0xffffff);
  specular = new Color(0x111111);
  shininess = 30;
  reflectivity = 1;
  refractionRatio = 0.98;
  combine = 0;
  wireframeLinecap = 'round';
  wireframeLinejoin = 'round';
  override fog = true;
  constructor(params: Record<string, unknown> = {}) {
    super();
    this.setValues(params);
    if (typeof params['color'] === 'number' || typeof params['color'] === 'string') {
      this.color = new Color(params['color'] as number);
    }
  }
}

export class MeshStandardMaterial extends Material {
  override type = 'MeshStandardMaterial';
  readonly isMeshStandardMaterial = true;
  color = new Color(0xffffff);
  roughness = 1;
  metalness = 0;
  emissive = new Color(0);
  emissiveIntensity = 1;
  normalScale = new Vector2(1, 1);
  envMapIntensity = 1;
  override flatShading = false;
  override wireframe = false;
  constructor(params: Record<string, unknown> = {}) {
    super();
    this.setValues(params);
    if (typeof params['color'] === 'number' || typeof params['color'] === 'string') {
      this.color = new Color(params['color'] as number);
    }
    if (typeof params['emissive'] === 'number') {
      this.emissive = new Color(params['emissive'] as number);
    }
  }
}

export class MeshLambertMaterial extends Material {
  override type = 'MeshLambertMaterial';
  readonly isMeshLambertMaterial = true;
  color = new Color(0xffffff);
  emissive = new Color(0);
  emissiveIntensity = 1;
  constructor(params: Record<string, unknown> = {}) {
    super();
    this.setValues(params);
    if (typeof params['color'] === 'number') {
      this.color = new Color(params['color'] as number);
    }
  }
}

export class MeshPhongMaterial extends Material {
  override type = 'MeshPhongMaterial';
  readonly isMeshPhongMaterial = true;
  color = new Color(0xffffff);
  specular = new Color(0x111111);
  shininess = 30;
  emissive = new Color(0);
  emissiveIntensity = 1;
  normalScale = new Vector2(1, 1);
  constructor(params: Record<string, unknown> = {}) {
    super();
    this.setValues(params);
    if (typeof params['color'] === 'number') {
      this.color = new Color(params['color'] as number);
    }
  }
}

export class MeshPhysicalMaterial extends MeshStandardMaterial {
  override type = 'MeshPhysicalMaterial';
  readonly isMeshPhysicalMaterial = true;
  clearcoat = 0;
  clearcoatRoughness = 0;
  transmission = 0;
  thickness = 0;
  ior = 1.5;
  sheen = 0;
  sheenRoughness = 1;
  sheenColor = new Color(0);
}

export class ShaderMaterial extends Material {
  override type = 'ShaderMaterial';
  readonly isShaderMaterial = true;
  override uniforms: Record<string, { value: any }> = {};
  vertexShader = '';
  fragmentShader = '';
  linewidth = 1;
  override wireframe = false;
  override wireframeLinewidth = 1;
  lights = false;
  clipping = false;
  extensions: Record<string, boolean> = {};
  glslVersion: string | null = null;
  constructor(params: Record<string, unknown> = {}) {
    super();
    this.setValues(params);
  }
}

export class Uniform<T = any> {
  value: T;
  constructor(value: T) {
    this.value = value;
  }
  clone(): Uniform<T> {
    return new Uniform(this.value);
  }
}
