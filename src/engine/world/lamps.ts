/**
 * Distant lamps (cranes, cargo ship, skyline, rescue boat nav/obstruction lights): one merged mesh, one material;
 * brightness over time in gpu/wgsl/custom/lamps.wgsl.
 */
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from '../three/binds';

/** Blink pattern per lamp: period (seconds; 0 = steady), phase (0..1), and lit fraction each cycle. */
interface Blink {
  period: number;
  phase: number;
  lit: number;
}

type Part = { pos: ArrayLike<number>; color: ArrayLike<number>; blink: Blink };

/** Pack added lamps into one geometry: copy positions; per-vertex color and blink data. */
const packLamps = (parts: readonly Part[]) => {
  const total = parts.reduce((n, p) => n + p.pos.length, 0),
    pos = new Float32Array(total),
    col = new Float32Array(total),
    lamp = new Float32Array(total);
  let at = 0;
  for (const { pos: src, color, blink } of parts) {
    pos.set(src, at);
    const [r, g, b] = [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0];
    for (let i = at; i < at + src.length; i += 3) {
      col[i] = r;
      col[i + 1] = g;
      col[i + 2] = b;
      lamp[i] = blink.period;
      lamp[i + 1] = blink.phase;
      lamp[i + 2] = blink.lit;
    }
    at += src.length;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('aLamp', new BufferAttribute(lamp, 3));
  return geo;
};

/**
 * Create a lamp batch. add takes geometry (any shape, often a small octahedron), color (linear RGB, may exceed 1), and blink;
 * build merges into one mesh. uTime may be shared across batches.
 */
export const createLamps = (uTime: { value: number } = { value: 0 }) => {
  const mat = new MeshBasicMaterial({ vertexColors: true, fog: false }),
    parts: Part[] = [];
  // Renderer uses this tag for WGSL and named uniforms (render/extract.ts, gpu/custom-specs.ts)
  mat.userData['gpuSpec'] = 'lamps';
  mat.userData['shaderUniforms'] = { uTime };
  return {
    uTime,
    /** Add a lamp; period 0 = steady-on. Args: geometry, color, period, phase, lit fraction. */
    add(
      geom: BufferGeometry | null | undefined,
      color: ArrayLike<number>,
      period = 0,
      phase = 0,
      lit = 0.5,
    ): void {
      const flat = geom?.index ? geom.toNonIndexed() : geom,
        pos = flat?.getAttribute('position');
      if (pos) parts.push({ pos: pos.array, color, blink: { period, phase, lit } });
    },
    /** Build mesh from added lamps (null if empty); more lamps can be added in a new batch. */
    build(): Mesh | null {
      if (!parts.length) return null;
      const geo = packLamps(parts.splice(0));
      const mesh = new Mesh(geo, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    },
  };
};

export type Lamps = ReturnType<typeof createLamps>;
