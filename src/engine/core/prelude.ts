import {
  type Object3D,
  Euler,
  RepeatWrapping,
  CatmullRomCurve3,
  TubeGeometry,
  Quaternion,
  MeshBasicMaterial,
  Mesh,
  type Material,
  MeshStandardMaterial,
  Color,
  Vector3,
  Box3,
  Matrix4,
  CylinderGeometry,
  LinearFilter,
  RGBAFormat,
  BufferAttribute,
  type InterleavedBufferAttribute,
  NoColorSpace,
  BufferGeometry,
  DataTexture,
  BoxGeometry,
  Group,
  UnsignedByteType,
} from '../three/binds';
import type { AttributeGPUType } from 'three';

import { log } from './log';
const readDefined = <DefinedValue>(
  definedValue: DefinedValue | null | undefined,
): NonNullable<DefinedValue> => {
  if (definedValue === null || definedValue === undefined) {
    throw new Error('Expected a defined value');
  }
  return definedValue;
};

/** Module registry helper (was missing from artifact extract). */
const assignModule = Object.assign;
const sunConfig = {
    dir: new Vector3(0.916, 0.225, 0.331).normalize(),
    color: new Color(1, 0.72, 0.42),
    intensity: 9,
  },
  skyPalette = {
    zenith: new Color(0.055, 0.085, 0.13),
    horizon: new Color(0.95, 0.55, 0.28),
    horizonAway: new Color(0.16, 0.22, 0.3),
    fog: new Color(0.42, 0.47, 0.52),
  },
  playerDims = {
    eye: 1.68,
    crouchEye: 1.05,
    radius: 0.32,
    height: 1.8,
    fov: 74,
    viewFov: 54,
  },
  qualityFrame = 0,
  qualityScale = 1,
  qualityPresets = {
    test: {
      name: 'test',
      scale: 1,
      msaa: 0,
      shadow: 1_024,
      tex: 256,
      volSteps: 10,
      fxRng: true,
      planar: 0.5,
      bloom: true,
      motionBlur: false,
      rain: 0.4,
    },
    low: {
      name: 'low',
      scale: 0.7,
      msaa: 0,
      shadow: 2_048,
      tex: 512,
      volSteps: 12,
      fxRng: false,
      planar: 0,
      bloom: true,
      motionBlur: false,
      rain: 0.5,
    },
    medium: {
      name: 'medium',
      scale: 0.85,
      msaa: 2,
      shadow: 2_048,
      tex: 1_024,
      volSteps: 16,
      fxRng: true,
      planar: 0.5,
      bloom: true,
      motionBlur: false,
      rain: 0.8,
    },
    high: {
      name: 'high',
      scale: 1,
      msaa: 4,
      shadow: 4_096,
      // 2048 doubles only hero surfaces (materials resolveTexSize); every other bake stays capped at 1024
      tex: 2_048,
      volSteps: 24,
      fxRng: true,
      planar: 0.5,
      bloom: true,
      motionBlur: true,
      rain: 1,
    },
    ultra: {
      name: 'ultra',
      scale: 1,
      msaa: 4,
      shadow: 4_096,
      tex: 2_048,
      volSteps: 40,
      fxRng: true,
      planar: 1,
      bloom: true,
      motionBlur: true,
      rain: 1,
    },
  };
const resolveQuality = function resolveQuality(name: string) {
  if (name && Object.hasOwn(qualityPresets, name)) {
    return { ...qualityPresets[name as keyof typeof qualityPresets] };
  }
  if (
    /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900)
  ) {
    return { ...qualityPresets.low };
  }
  let gpuName = '';
  try {
    const canvas = document.createElement('canvas'),
      gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (gl) {
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      gpuName = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      const loseExt = gl.getExtension('WEBGL_lose_context');
      if (loseExt) {
        loseExt.loseContext();
      }
    }
  } catch {
    // probing WebGL support is best-effort; a failure means no extension to release
  }
  return {
    ...(() => {
      if (
        /SwiftShader|llvmpipe|Software|Mali|Adreno|PowerVR/i.test(gpuName) ||
        (/Intel/i.test(gpuName) && !/Arc/i.test(gpuName))
      ) {
        return qualityPresets.medium;
      }
      return qualityPresets.high;
    })(),
  };
};
type EventHandler = (payload?: unknown) => void;
const createEventBus = function createEventBus() {
  const handlers = new Map<string, EventHandler[]>();
  return {
    on(event: string, handler: EventHandler) {
      return (
        handlers.has(event) || handlers.set(event, []),
        readDefined(handlers.get(event)).push(handler),
        (): void => {
          this.off(event, handler);
        }
      );
    },
    off(event: string, handler: EventHandler): void {
      const list = handlers.get(event);
      if (list) {
        const idx = list.indexOf(handler);
        if (idx >= 0) {
          list.splice(idx, 1);
        }
      }
    },
    emit(event: string, payload?: unknown): void {
      const list = handlers.get(event);
      if (list) {
        for (let i = 0; i < list.length; i += 1) {
          try {
            readDefined(list[i])(payload);
          } catch (handlerError: unknown) {
            log.error(`[events] handler for "${event}" threw`, handlerError);
          }
        }
      }
    },
  };
};
interface Rng {
  (): number;
  range(min: number, max: number): number;
  int(min: number, max: number): number;
  pick<Item>(items: readonly Item[]): Item;
  sign(): -1 | 1;
  fork(): Rng;
}
const createRng = function createRng(seed = 1_337): Rng {
  let state = seed >>> 0;
  const rng = ((): number => {
    state = state | 0;
    state = (state + 1_831_565_813) | 0;
    let hash = Math.imul(state ^ (state >>> 15), 1 | state);
    return (
      (hash = (hash + Math.imul(hash ^ (hash >>> 7), 61 | hash)) ^ hash),
      ((hash ^ (hash >>> 14)) >>> 0) / 4_294_967_296
    );
  }) as Rng;
  return (
    (rng.range = (min: number, max: number): number => min + (max - min) * rng()),
    (rng.int = (min: number, max: number): number => Math.floor(min + (max - min + 1) * rng())),
    (rng.pick = <Item>(items: readonly Item[]): Item =>
      readDefined(items[Math.floor(rng() * items.length)])),
    (rng.sign = (): 1 | -1 =>
      ((): 1 | -1 => {
        if (rng() < 0.5) {
          return -1;
        }
        return 1;
      })()),
    (rng.fork = () => createRng(Math.floor(rng() * 4_294_967_296))),
    rng
  );
};
const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value)),
  lerp = (a: number, b: number, t: number): number => a + (b - a) * t,
  saturate = (value: number): number => Math.min(1, Math.max(0, value)),
  smoothstep = (edge0: number, edge1: number | null = null, x: number | null = null): number => {
    const smoothed =
      edge1 === null || x === null ? saturate(edge0) : saturate((x - edge0) / (edge1 - edge0));
    return smoothed * smoothed * (3 - 2 * smoothed);
  },
  damp = (current: number, target: number, rate: number, dt: number): number =>
    target + (current - target) * Math.exp(-rate * dt);
const noop = (): void => {},
  emptySystems = {
    ground: () => ({
      stub: true,
      update: noop,
      wetnessAt: (): number => 0.5,
      isPuddle: (): boolean => false,
    }),
    backdrop: () => ({ stub: true, update: noop }),
    fx: () => ({
      stub: true,
      update: noop,
      muzzleFlash: noop,
      tracer: noop,
      impact: noop,
      sparks: noop,
      smoke: noop,
      explosion: noop,
      debris: noop,
      shell: noop,
      decal: noop,
      dust: noop,
      clear: noop,
      splash: noop,
      addEmitter: () => ({ stop: noop, setPos: noop }),
    }),
    audio: () => {
      const loopHandle = { setPos: noop, setGain: noop, setPitch: noop, stop: noop };
      return {
        stub: true,
        update: noop,
        resume: noop,
        play: noop,
        loop: () => loopHandle,
        setIntensity: noop,
        setInterior: noop,
        setVolume: noop,
        setPaused: noop,
      };
    },
    weapon: () => ({
      stub: true,
      update: noop,
      reset: noop,
      setVisible: noop,
      ammo: 30,
      magSize: 30,
      reserve: 120,
      state: 'idle',
      name: 'KR-7',
      ads: 0,
      spread: 0.01,
    }),
    enemies: () => ({
      stub: true,
      list: [],
      update: noop,
      spawn: (): null => null,
      raycast: (): null => null,
      aliveCount: (): number => 0,
      clear: noop,
      alert: noop,
    }),
    hud: () => ({
      stub: true,
      update: noop,
      show: noop,
      setObjective: noop,
      message: noop,
      hitmarker: noop,
    }),
    mats: () => {
      const cache = new Map<string, MeshStandardMaterial>();
      return {
        stub: true,
        get: (name: string) => (
          cache.has(name) ||
            cache.set(name, new MeshStandardMaterial({ color: 7_829_367, roughness: 0.7 })),
          readDefined(cache.get(name))
        ),
        emissive: (color = 16_777_215, intensity = 4) =>
          new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity) }),
        names: [],
        decal: () => ({
          material: new MeshBasicMaterial({ transparent: true, opacity: 0 }),
          aspect: 1,
        }),
        label: () => ({
          material: new MeshBasicMaterial({ transparent: true, opacity: 0 }),
          aspect: 4,
        }),
        uniforms: { wet: { value: 1 } },
        update: noop,
      };
    },
  };
const atKey = function atKey<Table extends object>(
  table: Table,
  key: string,
): Table[keyof Table] | undefined {
  return (() => {
    if (Object.hasOwn(table, key)) {
      return table[key as keyof Table];
    }
    return undefined;
  })();
};
type GeomAttr = BufferAttribute | InterleavedBufferAttribute;
type MorphMap = Record<string, GeomAttr[] | undefined>;

const morphMapOf = function morphMapOf(geo: BufferGeometry): MorphMap {
  return geo.morphAttributes;
};
const mergeGeometries = function mergeGeometries(
  geometries: BufferGeometry[],
  useGroups: boolean = false,
): BufferGeometry | null {
  const first = geometries[0];
  if (!first) {
    return null;
  }
  const isIndexed = first.index !== null,
    attributesUsed = new Set(Object.keys(first.attributes)),
    morphAttributesUsed = new Set(Object.keys(first.morphAttributes)),
    attributes: Record<string, GeomAttr[]> = {},
    morphAttributes: Record<string, GeomAttr[][]> = {},
    morphTargetsRelative = first.morphTargetsRelative,
    mergedGeometry = new BufferGeometry();
  let offset = 0;
  for (let i = 0; i < geometries.length; i += 1) {
    const geometry = geometries[i];
    if (!geometry) {
      return null;
    }
    let attributesCount = 0;
    if (isIndexed !== (geometry.index !== null)) {
      return (
        log.error(
          `THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ${i}` +
            '. All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them.',
        ),
        null
      );
    }
    for (const name in geometry.attributes) {
      if (!attributesUsed.has(name)) {
        return (
          log.error(
            `THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ${i}` +
              '. All geometries must have compatible attributes; make sure "' +
              name +
              '" attribute exists among all geometries, or in none of them.',
          ),
          null
        );
      }
      const attr = geometry.attributes[name];
      if (!attr) {
        continue;
      }
      let bucket = attributes[name];
      if (bucket === undefined) {
        bucket = [];
        attributes[name] = bucket;
      }
      bucket.push(attr);
      attributesCount += 1;
    }
    if (attributesCount !== attributesUsed.size) {
      return (
        log.error(
          `THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ${i}` +
            '. Make sure all geometries have the same number of attributes.',
        ),
        null
      );
    }
    if (morphTargetsRelative !== geometry.morphTargetsRelative) {
      return (
        log.error(
          `THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ${i}` +
            '. .morphTargetsRelative must be consistent throughout all geometries.',
        ),
        null
      );
    }
    const morphs = morphMapOf(geometry);
    for (const name in morphs) {
      if (!morphAttributesUsed.has(name)) {
        return (
          log.error(
            `THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ${i}` +
              '.  .morphAttributes must be consistent throughout all geometries.',
          ),
          null
        );
      }
      const morph = morphs[name];
      if (!morph) {
        continue;
      }
      let bucket = morphAttributes[name];
      if (bucket === undefined) {
        bucket = [];
        morphAttributes[name] = bucket;
      }
      bucket.push(morph);
    }
    if (useGroups) {
      let count: number | undefined;
      const position = geometry.attributes['position'];
      if (isIndexed) {
        count = geometry.index ? geometry.index.count : undefined;
      } else if (position !== undefined) {
        count = position.count;
      }
      if (count === undefined) {
        return (
          log.error(
            `THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ${i}` +
              '. The geometry must have either an index or a position attribute',
          ),
          null
        );
      }
      mergedGeometry.addGroup(offset, count, i);
      offset += count;
    }
  }
  if (isIndexed) {
    let indexOffset = 0;
    const mergedIndex: number[] = [];
    for (let i = 0; i < geometries.length; i += 1) {
      const geo = geometries[i];
      const index = geo?.index;
      const position = geo?.attributes['position'];
      if (!index || !position) {
        return null;
      }
      for (let j = 0; j < index.count; j += 1) {
        mergedIndex.push(index.getX(j) + indexOffset);
      }
      indexOffset += position.count;
    }
    mergedGeometry.setIndex(mergedIndex);
  }
  for (const name in attributes) {
    const attrs = attributes[name];
    const mergedAttribute = (() => {
      if (attrs) {
        return mergeAttributes(attrs);
      }
      return null;
    })();
    if (!mergedAttribute) {
      return (
        log.error(
          `THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the ${name}` +
            ' attribute.',
        ),
        null
      );
    }
    mergedGeometry.setAttribute(name, mergedAttribute);
  }
  const outMorphs = morphMapOf(mergedGeometry);
  for (const name in morphAttributes) {
    const group = morphAttributes[name];
    const firstMorph = group?.[0];
    if (!group || !firstMorph) {
      continue;
    }
    const numMorphTargets = firstMorph.length;
    if (numMorphTargets === 0) {
      break;
    }
    outMorphs[name] = [];
    for (let i = 0; i < numMorphTargets; i += 1) {
      const morphAttributesToMerge: GeomAttr[] = [];
      for (let j = 0; j < group.length; j += 1) {
        const frame = group[j]?.[i];
        if (frame) {
          morphAttributesToMerge.push(frame);
        }
      }
      const mergedMorphAttribute = mergeAttributes(morphAttributesToMerge);
      if (!mergedMorphAttribute) {
        return (
          log.error(
            `THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the ${name}` +
              ' morphAttribute.',
          ),
          null
        );
      }
      outMorphs[name]?.push(mergedMorphAttribute);
    }
  }
  return mergedGeometry;
};
type NumArrayCtor = new (length: number) => Float32Array;
const attrGpuType = function attrGpuType(attr: GeomAttr): AttributeGPUType | undefined {
  return 'gpuType' in attr ? attr.gpuType : undefined;
};
function mergeAttributes(attributes: GeomAttr[]): BufferAttribute | null {
  let TypedArray: NumArrayCtor | undefined,
    itemSize: number | undefined,
    normalized: boolean | undefined,
    gpuType: AttributeGPUType | undefined,
    gpuSeen = false,
    arrayLength = 0;
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes[i];
    if (!attribute) {
      return null;
    }
    const ctor = attribute.array.constructor as NumArrayCtor;
    if (TypedArray === undefined) {
      TypedArray = ctor;
    }
    if (TypedArray !== ctor) {
      return (
        log.error(
          'THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.array must be of consistent array types across matching attributes.',
        ),
        null
      );
    }
    if (itemSize === undefined) {
      itemSize = attribute.itemSize;
    }
    if (itemSize !== attribute.itemSize) {
      return (
        log.error(
          'THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.itemSize must be consistent across matching attributes.',
        ),
        null
      );
    }
    if (normalized === undefined) {
      normalized = attribute.normalized;
    }
    if (normalized !== attribute.normalized) {
      return (
        log.error(
          'THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.normalized must be consistent across matching attributes.',
        ),
        null
      );
    }
    const gpu = attrGpuType(attribute);
    if (!gpuSeen) {
      gpuType = gpu;
      gpuSeen = true;
    } else if (gpuType !== gpu) {
      return (
        log.error(
          'THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.gpuType must be consistent across matching attributes.',
        ),
        null
      );
    }
    arrayLength += attribute.count * itemSize;
  }
  if (!TypedArray || itemSize === undefined || normalized === undefined) {
    return null;
  }
  const array = new TypedArray(arrayLength),
    result = new BufferAttribute(array, itemSize, normalized);
  let offset = 0;
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes[i];
    if (!attribute) {
      return null;
    }
    if ('isInterleavedBufferAttribute' in attribute && attribute.isInterleavedBufferAttribute) {
      const tupleOffset = offset / itemSize;
      for (let j = 0, elementCount = attribute.count; j < elementCount; j += 1) {
        for (let component = 0; component < itemSize; component += 1) {
          const value = attribute.getComponent(j, component);
          result.setComponent(j + tupleOffset, component, value);
        }
      }
    } else {
      array.set(attribute.array, offset);
    }
    offset += attribute.count * itemSize;
  }
  if (gpuType !== undefined) {
    result.gpuType = gpuType;
  }
  return result;
}
const tmpVec3 = new Vector3();
const makeBoxGeometry = function makeBoxGeometry(
  width: number,
  height: number,
  depth = 1,
  origin = 'center',
): BoxGeometry {
  const geo = new BoxGeometry(width, height, depth),
    uv = geo.attributes['uv'],
    pos = geo.attributes['position'],
    normal = geo.attributes['normal'];
  for (let i = 0; i < readDefined(uv).count; i += 1) {
    const nx = Math.abs(readDefined(normal).getX(i)),
      ny = Math.abs(readDefined(normal).getY(i)),
      x = readDefined(pos).getX(i),
      y = readDefined(pos).getY(i),
      z = readDefined(pos).getZ(i);
    if (nx > 0.5) {
      readDefined(uv).setXY(i, z, y);
    } else {
      if (ny > 0.5) {
        readDefined(uv).setXY(i, x, z);
      } else {
        readDefined(uv).setXY(i, x, y);
      }
    }
  }
  return (origin === 'bottom' && geo.translate(0, height / 2, 0), geo);
};
const makeRibbonGeometry = function makeRibbonGeometry(
  width: number,
  height: number,
  depth = 1,
  radius = 0.02,
  origin = 'center',
): BoxGeometry {
  radius = Math.min(radius, width / 2 - 1e-4, height / 2 - 1e-4, depth / 2 - 1e-4);
  const geo = new BoxGeometry(width, height, depth, 3, 3, 3),
    pos = geo.attributes['position'],
    normal = geo.attributes['normal'],
    uv = geo.attributes['uv'],
    halfW = width / 2,
    halfH = height / 2,
    halfD = depth / 2,
    snapCoord = (coord: number, half: number): number => {
      const absV = Math.abs(coord),
        sign = Math.sign(coord);
      return absV > half - 1e-5 ? sign * half : sign * (half - radius);
    };
  for (let i = 0; i < readDefined(pos).count; i += 1) {
    let x = snapCoord(readDefined(pos).getX(i), halfW),
      y = snapCoord(readDefined(pos).getY(i), halfH),
      z = snapCoord(readDefined(pos).getZ(i), halfD);
    const innerX = Math.max(-(halfW - radius), Math.min(halfW - radius, x)),
      innerY = Math.max(-(halfH - radius), Math.min(halfH - radius, y)),
      innerZ = Math.max(-(halfD - radius), Math.min(halfD - radius, z));
    tmpVec3.set(x - innerX, y - innerY, z - innerZ);
    if (tmpVec3.lengthSq() > 1e-10) {
      tmpVec3.normalize();
      const nx = readDefined(normal).getX(i),
        ny = readDefined(normal).getY(i),
        nz = readDefined(normal).getZ(i);
      if (
        ((): 0 | 1 => {
          if (Math.abs(x) > halfW - 1e-5) {
            return 1;
          }
          return 0;
        })() +
          ((): 0 | 1 => {
            if (Math.abs(y) > halfH - 1e-5) {
              return 1;
            }
            return 0;
          })() +
          ((): 0 | 1 => {
            if (Math.abs(z) > halfD - 1e-5) {
              return 1;
            }
            return 0;
          })() >=
        2
      ) {
        x = innerX + tmpVec3.x * radius;
        y = innerY + tmpVec3.y * radius;
        z = innerZ + tmpVec3.z * radius;
        readDefined(normal).setXYZ(i, tmpVec3.x, tmpVec3.y, tmpVec3.z);
      } else {
        readDefined(normal).setXYZ(i, nx, ny, nz);
      }
    }
    readDefined(pos).setXYZ(i, x, y, z);
    const ax = Math.abs(readDefined(normal).getX(i)),
      ay = Math.abs(readDefined(normal).getY(i)),
      az = Math.abs(readDefined(normal).getZ(i));
    if (ax >= ay && ax >= az) {
      readDefined(uv).setXY(i, z, y);
    } else {
      if (ay >= ax && ay >= az) {
        readDefined(uv).setXY(i, x, z);
      } else {
        readDefined(uv).setXY(i, x, y);
      }
    }
  }
  return (origin === 'bottom' && geo.translate(0, height / 2, 0), geo);
};
const makeTubeGeometry = function makeTubeGeometry(
  rTop: number,
  rBot: number,
  height = 1,
  segments = 16,
  open = false,
  origin = 'center',
): CylinderGeometry {
  const geo = new CylinderGeometry(rTop, rBot, height, segments, 1, open),
    uv = geo.attributes['uv'],
    pos = geo.attributes['position'],
    normal = geo.attributes['normal'],
    circumference = Math.PI * (rTop + rBot);
  for (let i = 0; i < readDefined(uv).count; i += 1) {
    if (Math.abs(readDefined(normal).getY(i)) > 0.9) {
      readDefined(uv).setXY(i, readDefined(pos).getX(i), readDefined(pos).getZ(i));
    } else {
      readDefined(uv).setXY(i, readDefined(uv).getX(i) * circumference, readDefined(pos).getY(i));
    }
  }
  return (origin === 'bottom' && geo.translate(0, height / 2, 0), geo);
};
const makeLatheGeometry = function makeLatheGeometry(
  points: ReadonlyArray<Vector3 | [number, number, number]>,
  radius = 0.03,
  radialSegments = 8,
  closed = false,
  tension = 0,
): TubeGeometry {
  const curvePoints = points.map((point): Vector3 =>
      ((): Vector3 => {
        if (Array.isArray(point)) {
          return new Vector3(point[0], point[1], point[2]);
        }
        return point;
      })(),
    ),
    curve = new CatmullRomCurve3(curvePoints, closed, 'catmullrom', tension),
    length = curve.getLength(),
    segments = Math.max(2, Math.ceil(length / Math.max(0.08, radius * 3))),
    geo = new TubeGeometry(curve, Math.min(segments, 400), radius, radialSegments, closed),
    uv = geo.attributes['uv'];
  for (let i = 0; i < readDefined(uv).count; i += 1) {
    readDefined(uv).setXY(
      i,
      readDefined(uv).getX(i) * length,
      readDefined(uv).getY(i) * Math.PI * 2 * radius,
    );
  }
  return geo;
};
const tmpMatrix4 = new Matrix4(),
  tmpQuat = new Quaternion(),
  tmpEuler = new Euler(),
  tmpVec3B = new Vector3(),
  tmpVec3C = new Vector3();
const poseTriple = function poseTriple(): [number, number, number] {
  return [0, 0, 0];
};
const setObjectPose = function setObjectPose<
  Target extends { applyMatrix4(matrix: Matrix4): Target },
>(
  target: Target,
  {
    p: position = poseTriple(),
    r: rotation = poseTriple(),
    s: scale = 1,
  }: {
    p?: [number, number, number];
    r?: [number, number, number];
    s?: number | [number, number, number];
  } = {},
) {
  return (
    tmpEuler.set(rotation[0], rotation[1], rotation[2]),
    tmpQuat.setFromEuler(tmpEuler),
    tmpVec3B.set(position[0], position[1], position[2]),
    typeof scale === 'number'
      ? tmpVec3C.set(scale, scale, scale)
      : tmpVec3C.set(scale[0], scale[1], scale[2]),
    tmpMatrix4.compose(tmpVec3B, tmpQuat, tmpVec3C),
    target.applyMatrix4(tmpMatrix4),
    target
  );
};
type PoseSample = readonly number[] | number;
const copyObjectPose = function copyObjectPose(
  geo: BufferGeometry,
  colorOrFn: PoseSample | ((x: number, y: number, z: number) => PoseSample),
): BufferGeometry {
  const pos = geo.attributes['position'];
  if (!pos) {
    return geo;
  }
  const count = pos.count,
    colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const sample = (() => {
      if (typeof colorOrFn === 'function') {
        return colorOrFn(pos.getX(i), pos.getY(i), pos.getZ(i));
      }
      return colorOrFn;
    })();
    const rgb = (() => {
      if (typeof sample === 'number') {
        return [sample, sample, sample];
      }
      return sample;
    })();
    colors[i * 3] = rgb[0] ?? 0;
    colors[i * 3 + 1] = rgb[1] ?? 0;
    colors[i * 3 + 2] = rgb[2] ?? 0;
  }
  return (geo.setAttribute('color', new BufferAttribute(colors, 3)), geo);
};
const geomAttr = function geomAttr(geo: BufferGeometry, name: string): GeomAttr | undefined {
  return geo.attributes[name];
};
const disposeObject = function disposeObject(
  geos: (BufferGeometry | null | undefined | false)[],
): BufferGeometry {
  const prepared = geos
    .filter((geo): geo is BufferGeometry => Boolean(geo))
    .map((geo) => {
      const position = geomAttr(geo, 'position');
      if (!geomAttr(geo, 'uv') && position) {
        geo.setAttribute('uv', new BufferAttribute(new Float32Array(position.count * 2), 2));
      }
      if (!geomAttr(geo, 'normal')) {
        geo.computeVertexNormals();
      }
      return geo;
    });
  if (!prepared.length) {
    return new BufferGeometry();
  }
  const anyColor = prepared.some((geo) => geomAttr(geo, 'color')),
    normalized = prepared.map((source) => {
      const geo = source;
      const position = geomAttr(geo, 'position');
      if (anyColor && !geomAttr(geo, 'color') && position) {
        const white = new Float32Array(position.count * 3).fill(1);
        geo.setAttribute('color', new BufferAttribute(white, 3));
      }
      for (const attrName of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv', 'color'].includes(attrName)) {
          geo.deleteAttribute(attrName);
        }
      }
      return geo;
    }),
    allIndexed = normalized.every((geo) => geo.index),
    noneIndexed = normalized.every((geo): boolean => !geo.index),
    mergeable = (() => {
      if (allIndexed || noneIndexed) {
        return normalized;
      }
      // 混合索引/非索引时给非索引几何补顺序索引，保留所有索引几何（避免 .toNonIndexed() 膨胀 3–6×）
      return normalized.map((geo) => {
        if (geo.index) return geo;
        const n = geomAttr(geo, 'position')?.count ?? 0;
        const idx = n > 65_535 ? new Uint32Array(n) : new Uint16Array(n);
        for (let i = 0; i < n; i += 1) idx[i] = i;
        geo.setIndex(new BufferAttribute(idx, 1));
        return geo;
      });
    })();
  return mergeGeometries(mergeable, false) ?? new BufferGeometry();
};
const isMeshNode = function isMeshNode(obj: Object3D): obj is Mesh {
  return (obj as Mesh).isMesh;
};
/**
 * Merge static scene into fewer meshes by material, shadow flags, and layer. When cellSize > 0, also split
 * merges by the xz grid cell of each object's center so each chunk has its own bounds for frustum culling
 * (at the cost of more draw calls).
 */
const setCastReceiveShadow = function setCastReceiveShadow(
  root: Object3D,
  {
    castShadow = true,
    receiveShadow = true,
    cellSize = 0,
  }: { castShadow?: boolean; receiveShadow?: boolean; cellSize?: number } = {},
): Group {
  root.updateMatrixWorld(true);
  const cellBox = new Box3(),
    cellCenter = new Vector3();
  const STATIC_LOD_DISTANCE = 55;
  const buckets = new Map<
      string,
      {
        mat: Material;
        geos: BufferGeometry[];
        lodGeos: BufferGeometry[];
        hasLod: boolean;
        cast: boolean;
        recv: boolean;
        layers: number;
      }
    >(),
    unmerged: Mesh[] = [];
  root.traverse((obj): void => {
    if (!isMeshNode(obj)) {
      return;
    }
    let node: Object3D | null = obj,
      noMerge = false;
    for (; node;) {
      if (node.userData && node.userData['noMerge']) {
        noMerge = true;
        break;
      }
      node = node.parent;
    }
    const flags = obj as unknown as Record<string, unknown>;
    if (
      noMerge ||
      flags['isSkinnedMesh'] ||
      flags['isInstancedMesh'] ||
      Array.isArray(obj.material)
    ) {
      unmerged.push(obj);
      return;
    }
    const mat = obj.material;
    const key =
      mat.uuid +
      (obj.castShadow ? 'c' : 'n') +
      (obj.receiveShadow ? 'r' : 'n') +
      ':' +
      obj.layers.mask +
      ((): string => {
        if (cellSize <= 0) {
          return '';
        }
        cellBox.setFromObject(obj).getCenter(cellCenter);
        return `@${Math.floor(cellCenter.x / cellSize)},${Math.floor(cellCenter.z / cellSize)}`;
      })();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        mat,
        geos: [],
        lodGeos: [],
        hasLod: false,
        cast: obj.castShadow,
        recv: obj.receiveShadow,
        layers: obj.layers.mask,
      };
      buckets.set(key, bucket);
    }
    const geo = obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);
    bucket.geos.push(geo);
    const lod1 = obj.userData?.['lod1Geometry'] as BufferGeometry | undefined;
    if (lod1) {
      bucket.hasLod = true;
      const lg = lod1.clone();
      lg.applyMatrix4(obj.matrixWorld);
      bucket.lodGeos.push(lg);
    } else if (obj.userData?.['lod1Omit']) {
      bucket.hasLod = true;
    } else {
      bucket.lodGeos.push(geo);
    }
  });
  const group = new Group();
  for (const bucket of buckets.values()) {
    const mesh = new Mesh(disposeObject(bucket.geos), bucket.mat);
    mesh.castShadow = bucket.cast && castShadow;
    mesh.receiveShadow = bucket.recv && receiveShadow;
    mesh.layers.mask = bucket.layers;
    mesh.matrixAutoUpdate = false;
    if (bucket.hasLod) {
      if (bucket.lodGeos.length > 0) {
        mesh.userData['lodGeometry'] = disposeObject(bucket.lodGeos);
        mesh.userData['lodDistance'] = STATIC_LOD_DISTANCE;
      } else {
        mesh.userData['lodCullDistance'] = STATIC_LOD_DISTANCE;
      }
    }
    group.add(mesh);
  }
  for (const mesh of unmerged) {
    mesh.updateMatrixWorld(true);
    const worldMatrix = mesh.matrixWorld.clone();
    group.add(mesh);
    mesh.matrix.copy(worldMatrix);
    mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
  }
  group.updateMatrixWorld(true);
  return group;
};
const addChildMesh = function addChildMesh(
  geometry: BufferGeometry,
  material: Material | Material[],
  { cast: castShadow = true, recv: receiveShadow = true }: { cast?: boolean; recv?: boolean } = {},
) {
  const mesh = new Mesh(geometry, material);
  return ((mesh.castShadow = castShadow), (mesh.receiveShadow = receiveShadow), mesh);
};
const makeBlueNoiseTexture = function makeBlueNoiseTexture(): DataTexture {
  const data = new Uint8Array(262_144);
  let state = 2_654_435_769;
  const next = (): number => (
    (state = state ^ (state << 13)),
    (state = state >>> 0),
    (state = state ^ (state >>> 17)),
    (state = state ^ (state << 5)),
    (state = state >>> 0),
    state / 4_294_967_296
  );
  for (let i = 0; i < 256 * 256; i += 1) {
    data[i * 4] = next() * 256;
    data[i * 4 + 1] = next() * 256;
    data[i * 4 + 2] = next() * 256;
    data[i * 4 + 3] = 255;
  }
  const tex = new DataTexture(data, 256, 256, RGBAFormat, UnsignedByteType);
  return (
    (tex.wrapS = tex.wrapT = RepeatWrapping),
    (tex.magFilter = tex.minFilter = LinearFilter),
    (tex.generateMipmaps = false),
    (tex.colorSpace = NoColorSpace),
    (tex.needsUpdate = true),
    tex
  );
};
export {
  assignModule,
  atKey,
  setCastReceiveShadow,
  setObjectPose,
  createEventBus,
  makeLatheGeometry,
  saturate,
  disposeObject,
  copyObjectPose,
  sunConfig,
  makeBlueNoiseTexture,
  playerDims,
  qualityPresets,
  addChildMesh,
  makeBoxGeometry,
  makeRibbonGeometry,
  noop,
  clamp,
  lerp,
  emptySystems,
  skyPalette,
  createRng,
  damp,
  makeTubeGeometry,
  mergeGeometries,
  smoothstep,
  qualityFrame,
  qualityScale,
  readDefined,
  resolveQuality,
};
