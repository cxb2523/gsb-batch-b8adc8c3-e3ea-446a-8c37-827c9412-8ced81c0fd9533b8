import { Matrix4, Vector2, Vector4 } from './vector';
import { EventDispatcher } from './scene-graph';
import type {
  ColorSpace,
  MagnificationTextureFilter,
  MinificationTextureFilter,
  PixelFormat,
  RenderTargetOptions,
  TextureDataType,
  Wrapping,
} from './stub-types';

export class Texture extends EventDispatcher {
  readonly isTexture = true;
  id = Math.floor(Math.random() * 1e9);
  uuid = Math.random().toString(36).slice(2);
  name = '';
  image: any = null;
  mipmaps: unknown[] = [];
  mapping = 300;
  wrapS: Wrapping = 1001;
  wrapT: Wrapping = 1001;
  magFilter: MagnificationTextureFilter = 1006;
  minFilter: MinificationTextureFilter = 1008;
  anisotropy = 1;
  format: PixelFormat = 1023;
  internalFormat: string | null = null;
  type: TextureDataType = 1009;
  colorSpace: ColorSpace = '';
  encoding = 3000;
  offset = new Vector2(0, 0);
  repeat = new Vector2(1, 1);
  center = new Vector2(0, 0);
  rotation = 0;
  matrixAutoUpdate = true;
  matrix = new Matrix4();
  generateMipmaps = true;
  premultiplyAlpha = false;
  flipY = true;
  unpackAlignment = 4;
  channel = 0;
  needsUpdate = false;
  version = 0;
  userData: Record<string, any> = {};
  source: Source = new Source(null);
  isRenderTargetTexture = false;

  constructor(
    image: any = null,
    _mapping?: number,
    wrapS?: Wrapping,
    wrapT?: Wrapping,
    magFilter?: MagnificationTextureFilter,
    minFilter?: MinificationTextureFilter,
    format?: PixelFormat,
    type?: TextureDataType,
    anisotropy?: number,
    colorSpace?: ColorSpace,
  ) {
    super();
    this.image = image;
    if (wrapS !== undefined) this.wrapS = wrapS;
    if (wrapT !== undefined) this.wrapT = wrapT;
    if (magFilter !== undefined) this.magFilter = magFilter;
    if (minFilter !== undefined) this.minFilter = minFilter;
    if (format !== undefined) this.format = format;
    if (type !== undefined) this.type = type;
    if (anisotropy !== undefined) this.anisotropy = anisotropy;
    if (colorSpace !== undefined) this.colorSpace = colorSpace;
  }

  updateMatrix(): void {}
  dispose(): void {}
  clone(): this {
    return Object.assign(Object.create(Object.getPrototypeOf(this)), this);
  }
  copy(_source: Texture): this {
    return this;
  }
  transformUv(uv: Vector2): Vector2 {
    return uv;
  }
}

export class CanvasTexture extends Texture {
  readonly isCanvasTexture = true;
  constructor(
    canvas?: any,
    mapping?: number,
    wrapS?: Wrapping,
    wrapT?: Wrapping,
    magFilter?: MagnificationTextureFilter,
    minFilter?: MinificationTextureFilter,
    format?: PixelFormat,
    type?: TextureDataType,
    anisotropy?: number,
  ) {
    super(canvas, mapping, wrapS, wrapT, magFilter, minFilter, format, type, anisotropy);
  }
}

export class DataTexture extends Texture {
  readonly isDataTexture = true;
  constructor(
    data: ArrayLike<number> | ArrayBufferView | null = null,
    width = 1,
    height = 1,
    format?: PixelFormat,
    type?: TextureDataType,
    mapping?: number,
    wrapS?: Wrapping,
    wrapT?: Wrapping,
    magFilter?: MagnificationTextureFilter,
    minFilter?: MinificationTextureFilter,
    anisotropy?: number,
    colorSpace?: ColorSpace,
  ) {
    super(
      { data, width, height },
      mapping,
      wrapS,
      wrapT,
      magFilter,
      minFilter,
      format,
      type,
      anisotropy,
      colorSpace,
    );
    this.generateMipmaps = false;
    this.flipY = false;
  }
}
export class DepthTexture extends Texture {
  readonly isDepthTexture = true;
  compareFunction: number | null = null;
  constructor(
    width = 1,
    height = 1,
    type?: TextureDataType,
    mapping?: number,
    wrapS?: Wrapping,
    wrapT?: Wrapping,
    magFilter?: MagnificationTextureFilter,
    minFilter?: MinificationTextureFilter,
    anisotropy?: number,
    format?: PixelFormat,
  ) {
    super({ width, height }, mapping, wrapS, wrapT, magFilter, minFilter, format, type, anisotropy);
    this.image = { width, height };
    this.magFilter = magFilter ?? 1003;
    this.minFilter = minFilter ?? 1003;
    this.flipY = false;
    this.generateMipmaps = false;
  }
}
export class Source {
  data: any;
  dataVersion = 0;
  uuid = Math.random().toString(36).slice(2);
  constructor(data: any) {
    this.data = data;
  }
}

export class WebGLRenderTarget {
  readonly isWebGLRenderTarget = true;
  width: number;
  height: number;
  depth = 1;
  scissor = new Vector4(0, 0, 0, 0);
  scissorTest = false;
  viewport = new Vector4(0, 0, 0, 0);
  texture: Texture;
  depthTexture: DepthTexture | null = null;
  depthBuffer = true;
  stencilBuffer = false;
  resolveDepthBuffer = true;
  resolveStencilBuffer = true;
  samples = 0;
  constructor(width = 1, height = 1, options: RenderTargetOptions = {}) {
    this.width = width;
    this.height = height;
    this.texture = new Texture();
    this.texture.isRenderTargetTexture = true;
    if (options && typeof options === 'object') {
      const opts = options as Record<string, any>;
      if (opts['samples'] != null) this.samples = opts['samples'] as number;
      if (opts['depthTexture']) this.depthTexture = opts['depthTexture'] as DepthTexture;
      if (opts['type'] != null) this.texture.type = opts['type'] as TextureDataType;
      if (opts['format'] != null) this.texture.format = opts['format'] as PixelFormat;
      if (opts['magFilter'] != null) this.texture.magFilter = opts['magFilter'] as number;
      if (opts['minFilter'] != null) this.texture.minFilter = opts['minFilter'] as number;
      if (opts['colorSpace'] != null) this.texture.colorSpace = opts['colorSpace'] as string;
    }
  }
  setSize(width: number, height: number, _depth?: number): void {
    this.width = width;
    this.height = height;
  }
  clone(): this {
    return Object.assign(Object.create(Object.getPrototypeOf(this)), this);
  }
  copy(_source: WebGLRenderTarget): this {
    return this;
  }
  dispose(): void {}
}
