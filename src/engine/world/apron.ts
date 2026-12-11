/**
 * Pier ground (apron): material, uniform, marking map, and several ground maps.
 * The drawing methods are in gpu/wgsl/water/apron.wgsl; the height field and water accumulation are in world/apron-field.ts, and the detailed maps are in world/apron-maps.ts.
 *
 * The ground is divided according to the data of the terminal (QUAY of world/quay.ts): the landside quay crane track to the land APRON_BEYOND_RAIL to the shoreline is the front edge of the pier with cast-in-place concrete.
 * Further on land is paved asphalt.
 */
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
  Vector4,
} from '../three/binds';
import type { Texture } from 'three';
import { HEIGHT_MIN, HEIGHT_SPAN, PUDDLE_DEPTH, type FieldRect } from './apron-field';
import { paintYard } from './berth4-ground';
import { SHED } from './berth4-shed-kit';
import { YARD_LANES, YARD_STACKS } from './levels/berth4-yard';
import { QUAY } from './quay';

/**
 * How much wider (m) should the concrete at the front of the pier be laid from the quay crane track on the land side to the land: the traveling trolley and the bottom beam of the door leg extend about 1.5 m.
 * Leave another 3 m for the hatch cover and work straps for lashing. This strip must be load-bearing and cast in place together with the front edge.
 */
const APRON_BEYOND_RAIL = 4.5;
/** Side length of concrete silo (m): There is a shrinkage joint every 5 m or so on the cast-in-place dock surface. */
const BAY = 5;

/** An RGBA8 data map (no color space, linear sampling; only level 0 when mips is false: the shader always samples the map at level 0). */
export const dataTexture = (
  data: Uint8Array,
  w: number,
  h: number,
  opts: { repeat: boolean; mips: boolean; aniso?: number },
) => {
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = opts.repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = opts.mips ? LinearMipmapLinearFilter : LinearFilter;
  tex.generateMipmaps = opts.mips;
  tex.anisotropy = opts.aniso ?? 1;
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
};

/** Which area should the marking line be drawn on (the rectangle of world xz): the front section of the dock, Berth 4 plus the driveway of the yard, the box block and the warehouse door, leaving 4 m each. */
export const paintedArea = (yard: boolean) => {
  const xs: number[] = [QUAY.rails[0] - APRON_BEYOND_RAIL, QUAY.x],
    zs: number[] = [QUAY.z0, QUAY.z1];
  if (yard) {
    for (const lane of Object.values(YARD_LANES))
      for (const [x, z] of [lane.from, lane.to]) {
        xs.push(x - lane.width, x + lane.width);
        zs.push(z - lane.width, z + lane.width);
      }
    // The center of the box block is placed 8 m (half the length of a row of 40-foot boxes), and the four corners of the shed
    for (const s of YARD_STACKS) {
      xs.push(s.at[0] - 8, s.at[0] + 8);
      zs.push(s.at[1] - 8, s.at[1] + 8);
    }
    xs.push(SHED.x0, SHED.x1);
    zs.push(SHED.z0, SHED.z1);
  }
  const x0 = Math.min(...xs) - 4,
    z0 = Math.min(...zs) - 4;
  return { x0, z0, w: Math.max(...xs) + 4 - x0, h: Math.max(...zs) + 4 - z0 };
};

/**
 * Markings at the front of the pier (R yellow paint, G white paint):
 * - A 20 cm wide solid yellow line 1 m on the land side of each quay crane track: the boundary of the danger zone where the traveling trolley is pressed;
 * - The 10 m width between the two tracks is divided into three card collection lanes of about 3.5 m, with two white dotted lines in the middle (4 m drawn, 6 m empty);
 * - There is a solid yellow line along the inner side of the parapet: only cables can be tied and people can walk on the parapet.
 */
const paintQuay = (g: CanvasRenderingContext2D) => {
  const yellow = '#ff0000',
    white = '#00ff00',
    [r0, r1] = QUAY.rails,
    lane = (r1 - r0 - 2) / 3,
    line = (x: number, w: number, color: string, dash: number[] = []) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(x, QUAY.z0 + 0.5);
      g.lineTo(x, QUAY.z1 - 0.5);
      g.stroke();
    };
  line(r0 - 1, 0.2, yellow);
  line(r1 - 1, 0.2, yellow);
  for (const k of [1, 2]) line(r0 + 1 + lane * k, 0.12, white, [4, 6]);
  line(QUAY.x - 1.3, 0.1, yellow);
  g.setLineDash([]);
};

/** Marking texture pixels per metre: 10–20 cm line width; at 28 px/m a line is 3–6 px wide so edges stay sharp up close. */
const MARK_PX_PER_M = { high: 28, low: 14 } as const;
/** The longest side of the canvas (the size that can fit both the browser and the graphics card). */
const MARK_MAX_PX = 4_096;

/**
 * Marking map (MARK_PX_PER_M pixels per meter, facing the painted piece); Berth 4 repaint yard (paintYard in world/berth4-ground.ts).
 * redraw() redraw (after the font is loaded, the spray text is changed to the official font).
 */
export const marksTexture = (
  painted: ReturnType<typeof paintedArea>,
  opts: { yard: boolean; font: string; hiRes: boolean },
) => {
  const canvas = document.createElement('canvas'),
    perM = Math.min(
      opts.hiRes ? MARK_PX_PER_M.high : MARK_PX_PER_M.low,
      MARK_MAX_PX / Math.max(painted.w, painted.h),
    );
  canvas.width = Math.ceil(painted.w * perM);
  canvas.height = Math.ceil(painted.h * perM);
  const tex = new CanvasTexture(canvas);
  const redraw = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(perM, 0, 0, perM, -painted.x0 * perM, -painted.z0 * perM);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'butt';
    paintQuay(g);
    if (opts.yard) paintYard(g, opts.font);
    tex.needsUpdate = true;
  };
  tex.flipY = false;
  tex.colorSpace = NoColorSpace;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  redraw();
  return { tex, redraw };
};

export interface ApronTextures {
  mask: Texture;
  occ?: Texture;
  detail: Texture;
  detailN: Texture;
  marks: Texture;
  black: Texture;
}

/** Ground material (apron spec from gpu/water-specs.ts). uWater writes the water level every frame, and uRain writes the rainfall. */
export const buildApron = (
  textures: ApronTextures,
  field: FieldRect,
  marks: ReturnType<typeof paintedArea>,
  plane: FieldRect,
  wet: { value: number },
) => {
  const uniforms = {
      uTime: { value: 0 },
      uRain: { value: 0 },
      uWetG: wet,
      // Water level, starting point of height map and full grid, depth threshold for calculating puddles (apron-field.ts)
      uWater: { value: new Vector4(0, HEIGHT_MIN, HEIGHT_SPAN, PUDDLE_DEPTH) },
      uMaskRect: { value: new Vector4(field.x0, field.z0, 1 / field.w, 1 / field.h) },
      uMarkRect: {
        value: new Vector4(marks.x0, marks.z0, 1 / marks.w, 1 / marks.h),
      },
      // Where does the concrete start (x) and the side length of the bin?
      uApronX: { value: QUAY.rails[0] - APRON_BEYOND_RAIL },
      uBay: { value: BAY },
      uMask: { value: textures.mask },
      uMarks: { value: textures.marks },
      uDetail: { value: textures.detail },
      uDetailN: { value: textures.detailN },
      uReflOn: { value: 0 },
      uReflLod: { value: 0 },
      uReflMatrix: { value: new Matrix4() },
      uRefl: { value: textures.black as Texture | null },
      uOcc: { value: textures.occ ?? textures.black },
    },
    material = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  material.name = 'apron_wet';
  // The renderer selects custom WGSL (render/extract.ts, gpu/water-specs.ts) according to this mark, and reads uniform by name.
  material.userData['gpuSpec'] = 'apron';
  material.userData['shaderUniforms'] = uniforms;
  // The ground is covered with plane (apronRect of world/ground-setup.ts: leave another circle outside the site, and further away is the distant land)
  const mesh = new Mesh(
    new PlaneGeometry(plane.w, plane.h, 1, 1)
      .rotateX(-Math.PI / 2)
      .translate(plane.x0 + plane.w / 2, 0, plane.z0 + plane.h / 2),
    material,
  );
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'apron';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return { mesh, uniforms };
};
