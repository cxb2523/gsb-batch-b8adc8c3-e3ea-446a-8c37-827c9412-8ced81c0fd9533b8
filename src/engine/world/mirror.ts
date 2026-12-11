/**
 * Planar reflections on horizontal surfaces (apron puddles, sea).
 *
 * Before the main view each frame (render.addPrePass), mirror the camera below the plane and use an oblique near
 * clip (Lengyel 2005) to render the world into a texture; materials sample it via uReflMatrix. Texture and matrix
 * update together; when reusing every other frame, parallax drifts slightly. Up to MAX_REFLECTIONS (gpu/scene-draw.ts).
 * Skipped when quality disables planar reflection, camera is indoors/below the plane, or the plane is off-screen.
 */
import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  PerspectiveCamera,
  Plane,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from '../three/binds';
import type { Camera, Object3D, Texture } from 'three';
import type { CanvasRenderer } from '../context';
import type { RainBox } from './rain';

/** Reflection uniforms for materials (apron and sea specs in gpu/water-specs.ts). */
export interface MirrorUniforms {
  uReflOn: { value: number };
  uReflLod: { value: number };
  uReflMatrix: { value: Matrix4 };
  uRefl: { value: Texture | null };
}
interface MirrorHost {
  quality?: { planar?: number };
  level?: { interiorBoxes?: ReadonlyArray<RainBox> };
  render?: {
    resolution?: { x: number; y: number };
    renderWorld: (camera: PerspectiveCamera, target: WebGLRenderTarget, slot?: number) => void;
  };
}
export interface MirrorOptions {
  name: string;
  /** Renderer reflection slot (0 .. MAX_REFLECTIONS − 1), one per mirror. */
  slot: number;
  /** Reflection plane height (world y). */
  planeY: number;
  /** Reflection texture scale vs main view (also multiplied by quality.planar). */
  scale: number;
  /** World xz bounds for the plane; skip rendering when off-screen. */
  area: { x0: number; x1: number; z0: number; z1: number };
  /** Objects hidden while drawing the reflection (the plane itself, coplanar geometry). */
  hide: Object3D[];
  /**
   * Optional culling: hide meshes whose bounding sphere fails keep before rendering (instanced meshes are not culled).
   * Sea uses this to draw only water-side content (inland geometry below the fold does not appear on the surface).
   */
  only?: {
    scene: { traverseVisible: (fn: (o: Object3D) => void) => void };
    keep: (center: Vector3, radius: number) => boolean;
  };
  /** When heading is stable, redraw every N frames (1 = each frame); large turns force an immediate update. */
  every?: number;
}

/** Clip slightly below the plane so hull/quay geometry at the waterline stays in the reflection. */
const CLIP_BELOW = 0.03;
/**
 * Reuse up to two frames when the camera is nearly still (~33 ms latency for moving actors in the reflection).
 * Keeps frame rate when both apron and sea mirrors are visible (see docs/design-notes.md).
 */
const REUSE_FRAMES = 2;
/** Camera considered still: within ~4 cm translation or ~0.1° heading. */
const STILL = { move: 0.04, turn: 0.002 };
/** Heading change (rad, ~1°) that counts as a turn and forces an immediate redraw. */
const TURNED = 0.017;
/** Reflection size aligned to 32 px (rgba16float row bytes match WebGPU copy alignment); minimum 128. */
const ALIGN = 32;
/** Base reflection height in pixels for mip LOD; see sizeTarget. */
const REFL_LOD_BASE = 256;
/** World space → reflection UV (GL clip −1..1 → 0..1). */
const TO_UV = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** Whether (x,y,z) projects inside the view frustum (small margin). */
const onScreen = (m: ArrayLike<number>, x: number, y: number, z: number) => {
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
  if (w <= 0.01) return false;
  const cx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w,
    cy = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
  return Math.abs(cx) < 1.1 && Math.abs(cy) < 1.1;
};

const inArea = (a: MirrorOptions['area'], x: number, z: number) =>
  x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;

/** Whether center/corner rays hit the reflection plane inside area (grazing views can miss the grid). */
const raysHit = (inv: ArrayLike<number>, eye: Vector3, opts: MirrorOptions) => {
  for (const [nx, ny] of [
    [0, 0],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    // Far-plane point: inverse viewProj × (nx, ny, 1, 1)
    const w = inv[3]! * nx + inv[7]! * ny + inv[11]! + inv[15]!,
      px = (inv[0]! * nx + inv[4]! * ny + inv[8]! + inv[12]!) / w,
      py = (inv[1]! * nx + inv[5]! * ny + inv[9]! + inv[13]!) / w,
      pz = (inv[2]! * nx + inv[6]! * ny + inv[10]! + inv[14]!) / w,
      t = (opts.planeY - eye.y) / (py - eye.y);
    if (t > 0 && t <= 1 && inArea(opts.area, eye.x + (px - eye.x) * t, eye.z + (pz - eye.z) * t))
      return true;
  }
  return false;
};

/** Plane visibility: 7×7 grid on the plane, nearest point, center/corner rays—any hit counts. */
const areaVisible = (
  camera: Camera,
  eye: Vector3,
  opts: MirrorOptions,
  vp: Matrix4,
  inv: Matrix4,
) => {
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const m = vp.elements,
    { x0, x1, z0, z1 } = opts.area,
    y = opts.planeY;
  if (onScreen(m, Math.min(x1, Math.max(x0, eye.x)), y, Math.min(z1, Math.max(z0, eye.z))))
    return true;
  for (let i = 0; i <= 6; i += 1)
    for (let j = 0; j <= 6; j += 1)
      if (onScreen(m, x0 + ((x1 - x0) * i) / 6, y, z0 + ((z1 - z0) * j) / 6)) return true;
  return raysHit(inv.copy(vp).invert().elements, eye, opts);
};

/** Whether the camera lies inside an interior volume. */
const indoors = (boxes: ReadonlyArray<RainBox>, p: Vector3) =>
  boxes.some(({ min, max }) => {
    if (!min || !max) return false;
    const inY = p.y > (min.y ?? -Infinity) && p.y < (max.y ?? Infinity);
    return inY && p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z;
  });

/** Largest axis scale from a matrix (multiply bounding-sphere radius). */
const maxScale = (e: ArrayLike<number>) =>
  Math.sqrt(
    Math.max(
      e[0]! ** 2 + e[1]! ** 2 + e[2]! ** 2,
      e[4]! ** 2 + e[5]! ** 2 + e[6]! ** 2,
      e[8]! ** 2 + e[9]! ** 2 + e[10]! ** 2,
    ),
  );

/**
 * Oblique near clip (Lengyel 2005): replace the projection near plane with plane (n, d) in camera space.
 * Geometry below the reflection plane is excluded. proj is column-major GL layout, modified in place; inv is scratch.
 */
const obliqueNear = (proj: Matrix4, plane: Vector4, inv: Matrix4) => {
  const e = proj.elements,
    m = inv.copy(proj).invert().elements,
    sx = Math.sign(plane.x),
    sy = Math.sign(plane.y),
    // Clip-space corner farthest from the plane, back to camera space, dotted with the plane
    qx = m[0]! * sx + m[4]! * sy + m[8]! + m[12]!,
    qy = m[1]! * sx + m[5]! * sy + m[9]! + m[13]!,
    qz = m[2]! * sx + m[6]! * sy + m[10]! + m[14]!,
    qw = m[3]! * sx + m[7]! * sy + m[11]! + m[15]!,
    k = 2 / (plane.x * qx + plane.y * qy + plane.z * qz + plane.w * qw);
  e[2] = plane.x * k - e[3]!;
  e[6] = plane.y * k - e[7]!;
  e[10] = plane.z * k - e[11]!;
  e[14] = plane.w * k - e[15]!;
};

/** Create a mirror. pass goes to render.addPrePass; when disabled, materials fall back to env reflection. */
export const createMirror = (ctx: MirrorHost, uniforms: MirrorUniforms, opts: MirrorOptions) => {
  const camera = new PerspectiveCamera(),
    target = new WebGLRenderTarget(16, 16, {
      type: HalfFloatType,
      format: RGBAFormat,
      colorSpace: LinearSRGBColorSpace,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    }),
    tmp = {
      eye: new Vector3(),
      fwd: new Vector3(),
      up: new Vector3(),
      center: new Vector3(),
      size: new Vector2(),
      vp: new Matrix4(),
      inv: new Matrix4(),
      last: new Matrix4(),
      plane: new Plane(),
      clip: new Vector4(),
      normal: new Vector3(0, 1, 0),
    },
    hidden: Object3D[] = [],
    was: boolean[] = [];
  target.texture.name = opts.name;
  camera.matrixAutoUpdate = true;
  let age = 0;
  const state = { target, camera, enabled: true, active: false, pass };

  const off = () => {
    uniforms.uReflOn.value = 0;
    state.active = false;
  };
  /** Camera motion since last reflection draw: 0 still, 1 translate/small turn, 2 large turn. */
  const motion = (world: Matrix4) => {
    const a = world.elements,
      b = tmp.last.elements;
    // Angle between forward vectors (matrix third column)
    const turn = Math.acos(Math.min(1, a[8]! * b[8]! + a[9]! * b[9]! + a[10]! * b[10]!));
    if (turn > TURNED) return 2;
    for (let i = 0; i < 16; i += 1)
      if (Math.abs(a[i]! - b[i]!) >= (i >= 12 ? STILL.move : STILL.turn)) return 1;
    return 0;
  };
  const sizeTarget = (renderer: CanvasRenderer, quality: number) => {
    const res = ctx.render?.resolution,
      size = res && res.x > 8 ? res : renderer.getDrawingBufferSize(tmp.size),
      fit = (v: number) => Math.max(128, Math.round((v * quality * opts.scale) / ALIGN) * ALIGN),
      w = fit(size.x),
      h = fit(size.y);
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    // uReflLod mip bias uses 256 px reference height: pixel angle ≈ FOV/h;
    // log2(h/256) keeps blur consistent across resolutions and reflection sizes
    uniforms.uReflLod.value = Math.log2(h / REFL_LOD_BASE);
  };
  /** Mirror the camera below the plane: position, forward, and up flip in y. */
  const mirrorCamera = (from: PerspectiveCamera) => {
    const { eye, fwd, up, plane, clip } = tmp,
      y = opts.planeY;
    fwd.set(0, 0, -1).transformDirection(from.matrixWorld);
    up.set(0, 1, 0).transformDirection(from.matrixWorld);
    camera.position.set(eye.x, 2 * y - eye.y, eye.z);
    camera.up.set(up.x, -up.y, up.z);
    camera.lookAt(camera.position.x + fwd.x, camera.position.y - fwd.y, camera.position.z + fwd.z);
    camera.near = from.near;
    camera.far = from.far;
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.copy(from.projectionMatrix);
    plane.set(tmp.normal, -(y - CLIP_BELOW)).applyMatrix4(camera.matrixWorldInverse);
    obliqueNear(
      camera.projectionMatrix,
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant),
      tmp.inv,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    uniforms.uReflMatrix.value
      .multiplyMatrices(TO_UV, camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
  };
  /** Meshes to hide this pass: hide list plus only-filtered meshes. */
  const collectHidden = () => {
    hidden.length = 0;
    hidden.push(...opts.hide);
    const only = opts.only;
    only?.scene.traverseVisible((o) => {
      const mesh = o as Object3D & {
        isMesh?: boolean;
        isInstancedMesh?: boolean;
        geometry?: { boundingSphere?: { center: Vector3; radius: number } | null };
      };
      const sphere = mesh.isMesh && !mesh.isInstancedMesh ? mesh.geometry?.boundingSphere : null;
      if (!sphere) return;
      tmp.center.copy(sphere.center).applyMatrix4(o.matrixWorld);
      if (!only.keep(tmp.center, sphere.radius * maxScale(o.matrixWorld.elements))) hidden.push(o);
    });
  };
  const draw = () => {
    collectHidden();
    hidden.forEach((o, i) => {
      was[i] = o.visible;
      o.visible = false;
    });
    try {
      ctx.render?.renderWorld(camera, target, opts.slot);
    } finally {
      hidden.forEach((o, i) => {
        o.visible = was[i] ?? false;
      });
    }
  };

  function pass(renderer: CanvasRenderer, _sun: unknown, view: Camera): void {
    const quality = ctx.quality?.planar ?? 0,
      from = view as PerspectiveCamera;
    tmp.eye.setFromMatrixPosition(from.matrixWorld);
    if (
      !state.enabled ||
      quality <= 0 ||
      tmp.eye.y < opts.planeY + 0.03 ||
      indoors(ctx.level?.interiorBoxes ?? [], tmp.eye) ||
      !areaVisible(from, tmp.eye, opts, tmp.vp, tmp.inv)
    )
      return off();
    const moved = motion(from.matrixWorld),
      reuse =
        moved === 0
          ? Math.max(REUSE_FRAMES, (opts.every ?? 1) - 1)
          : moved === 1
            ? (opts.every ?? 1) - 1
            : 0;
    if (state.active && age < reuse) {
      age += 1;
      uniforms.uReflOn.value = 1;
      return;
    }
    age = 0;
    tmp.last.copy(from.matrixWorld);
    sizeTarget(renderer, quality);
    mirrorCamera(from);
    draw();
    uniforms.uRefl.value = target.texture;
    uniforms.uReflOn.value = 1;
    state.active = true;
  }
  return state;
};
