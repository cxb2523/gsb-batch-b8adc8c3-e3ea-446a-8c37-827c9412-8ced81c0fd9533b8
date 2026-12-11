import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, Material } from 'three';
import type { DecalResult, EngineModule, MaterialsApi, GameContext } from '../context';
import { propSizes } from '../physics';

export interface PropOpts {
  seed?: number;
  /** Height of stairs_metal (one floor, m). */
  height?: number;
  color?: string;
  doors?: number;
  wear?: number;
  lying?: boolean;
  open?: number;
  broken?: boolean;
  state?: string;
  stripe?: boolean;
  count?: number;
  courses?: number;
  lit?: boolean;
  posts?: string;
  /** gate_post: When 0, there is no card holder for connecting the door head. */
  catch?: number;
  sign?: string;
  rails?: string;
  forksUp?: number;
  flip?: boolean;
  dx?: number;
  dz?: number;
  reefer?: boolean;
  lean?: number;
  code?: string;
  number?: string;
  label?: string;
  text?: string;
  id?: string;
}

export type PropFactory = (ctx: GameContext, opts?: PropOpts) => unknown;

export type PropRegistrar = (name: string, build: PropFactory) => void;

export interface RngLike {
  (): number;
  range(min: number, max: number): number;
}

export type ColorSample = number | readonly number[];
export type VertexColor = (x: number, y: number, z: number) => ColorSample;
export type ColorArg = VertexColor | readonly number[];

export interface ColliderBox {
  min: number[];
  max: number[];
  surface?: string;
  bulletOnly?: boolean;
}

export interface Pose {
  p?: readonly number[];
  r?: readonly number[];
  s?: number | readonly number[];
}

export interface BoxOpts {
  r?: number;
  rot?: readonly number[] | null;
  col?: ColorArg | null;
  seg?: number;
  open?: boolean;
  flat?: boolean;
  tension?: number;
  caps?: boolean;
  r2?: number;
  twist?: number;
}

export interface PaintSlot {
  readonly body: boolean;
}

export interface FxFade {
  readonly fxFadeEdges: boolean;
}

export type BakeKey = Material | PaintSlot | FxFade;

export interface Mats extends MaterialsApi {
  label(text: string, opts?: object): DecalResult;
  decal(...args: unknown[]): DecalResult;
  emissive(color?: number, intensity?: number): Material;
}

export interface ShelfMats {
  wood: Material;
  card: Material;
  tape: Material;
  poly: Material;
  wrap: Material;
  drum: Material;
  drum2: Material;
  dark: Material;
}

export const numAt = function numAt(list: ArrayLike<number>, index: number): number {
  return list[index] ?? 0;
};

export const asModule = function asModule(value: unknown): EngineModule {
  if (value !== null && typeof value === 'object') {
    return value as EngineModule;
  }
  return {};
};

export const matsOf = function matsOf(ctx: GameContext): Mats {
  const api = ctx.mats;
  if (!api?.label || !api.decal || !api.emissive) {
    throw new Error('[props] materials unavailable');
  }
  return api as Mats;
};

export const propRowExists = function propRowExists(name: string): boolean {
  return Object.hasOwn(propSizes, name);
};
export const propRow = function propRow(name: string): (string | number)[] | undefined {
  if (!Object.hasOwn(propSizes, name)) {
    return undefined;
  }
  return propSizes[name as keyof typeof propSizes];
};

export const propSpec = function propSpec(name: string): [number, number, number, string, string] {
  const row = propRow(name);
  const sizeX = row?.[0];
  const sizeY = row?.[1];
  const sizeZ = row?.[2];
  const mat = row?.[3];
  const surface = row?.[4];
  return [
    typeof sizeX === 'number' ? sizeX : 1,
    typeof sizeY === 'number' ? sizeY : 1,
    typeof sizeZ === 'number' ? sizeZ : 1,
    typeof mat === 'string' ? mat : 'concrete',
    typeof surface === 'string' ? surface : 'concrete',
  ];
};

export const propNums = function propNums(name: string): [number, number, number] {
  const [sizeX, sizeY, sizeZ] = propSpec(name);
  return [sizeX, sizeY, sizeZ];
};

export const posAttr = function posAttr(
  geo: BufferGeometry,
): BufferAttribute | InterleavedBufferAttribute {
  const attr = geo.attributes['position'];
  if (!attr) {
    throw new Error('[props] geometry missing position');
  }
  return attr;
};

export const mutNums = function mutNums(array: ArrayLike<number>): {
  [index: number]: number;
  length: number;
} {
  return array;
};

export const includesName = function includesName(
  list: readonly string[],
  value: string | undefined,
): value is string {
  return value !== undefined && list.includes(value);
};
