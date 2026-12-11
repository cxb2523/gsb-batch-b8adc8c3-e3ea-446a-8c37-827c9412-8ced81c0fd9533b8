/**
 * Geometry from shapes and curves: ported line-by-line from three r180 ShapeGeometry, ExtrudeGeometry, TubeGeometry (MIT).
 * Vertex order, indices, and groups match three—run shape-geometries.parity.test.ts before edits.
 */
import { Curve, QuadraticBezierCurve3, Shape, ShapeUtils } from './curves';
import { BufferGeometry, Float32BufferAttribute } from './stubs';
import { Vector2, Vector3 } from './vector';

// ---------- ShapeGeometry ----------

export class ShapeGeometry extends BufferGeometry {
  override type = 'ShapeGeometry';
  parameters: { shapes: Shape | Shape[]; curveSegments: number };

  constructor(
    shapes: Shape | Shape[] = new Shape([
      new Vector2(0, 0.5),
      new Vector2(-0.5, -0.5),
      new Vector2(0.5, -0.5),
    ]),
    curveSegments = 12,
  ) {
    super();
    this.parameters = { shapes, curveSegments };

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    let groupStart = 0;
    let groupCount = 0;

    const addShape = (shape: Shape): void => {
      const indexOffset = vertices.length / 3;
      const points = shape.extractPoints(curveSegments);
      let shapeVertices = points.shape;
      const shapeHoles = points.holes;
      if (ShapeUtils.isClockWise(shapeVertices) === false) {
        shapeVertices = shapeVertices.reverse();
      }
      for (let i = 0, l = shapeHoles.length; i < l; i++) {
        const shapeHole = shapeHoles[i]!;
        if (ShapeUtils.isClockWise(shapeHole) === true) {
          shapeHoles[i] = shapeHole.reverse();
        }
      }
      const faces = ShapeUtils.triangulateShape(shapeVertices, shapeHoles);
      for (let i = 0, l = shapeHoles.length; i < l; i++) {
        shapeVertices = shapeVertices.concat(shapeHoles[i]!);
      }
      for (let i = 0, l = shapeVertices.length; i < l; i++) {
        const vertex = shapeVertices[i]!;
        vertices.push(vertex.x, vertex.y, 0);
        normals.push(0, 0, 1);
        uvs.push(vertex.x, vertex.y);
      }
      for (let i = 0, l = faces.length; i < l; i++) {
        const face = faces[i]!;
        indices.push(face[0]! + indexOffset, face[1]! + indexOffset, face[2]! + indexOffset);
        groupCount += 3;
      }
    };

    if (Array.isArray(shapes) === false) {
      addShape(shapes as Shape);
    } else {
      for (let i = 0; i < shapes.length; i++) {
        addShape(shapes[i]!);
        this.addGroup(groupStart, groupCount, i);
        groupStart += groupCount;
        groupCount = 0;
      }
    }

    this.setIndex(indices);
    this.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  }

  override copy(source: ShapeGeometry): this {
    super.copy(source);
    this.parameters = Object.assign({}, source.parameters);
    return this;
  }
}

// ---------- ExtrudeGeometry ----------

/** Custom UV generator (3 pts cap, 4 pts side); default WorldUVGenerator. */
export interface ExtrudeUVGenerator {
  generateTopUV(
    geometry: ExtrudeGeometry,
    vertices: number[],
    indexA: number,
    indexB: number,
    indexC: number,
  ): Vector2[];
  generateSideWallUV(
    geometry: ExtrudeGeometry,
    vertices: number[],
    indexA: number,
    indexB: number,
    indexC: number,
    indexD: number,
  ): Vector2[];
}

export interface ExtrudeGeometryOptions {
  curveSegments?: number | undefined;
  steps?: number | undefined;
  depth?: number | undefined;
  bevelEnabled?: boolean | undefined;
  bevelThickness?: number | undefined;
  bevelSize?: number | undefined;
  bevelOffset?: number | undefined;
  bevelSegments?: number | undefined;
  extrudePath?: Curve<Vector3> | undefined;
  UVGenerator?: ExtrudeUVGenerator | undefined;
}

export const WorldUVGenerator: ExtrudeUVGenerator = {
  generateTopUV(_geometry, vertices, indexA, indexB, indexC) {
    return [
      new Vector2(vertices[indexA * 3]!, vertices[indexA * 3 + 1]!),
      new Vector2(vertices[indexB * 3]!, vertices[indexB * 3 + 1]!),
      new Vector2(vertices[indexC * 3]!, vertices[indexC * 3 + 1]!),
    ];
  },
  generateSideWallUV(_geometry, vertices, indexA, indexB, indexC, indexD) {
    const at = (i: number, k: number): number => vertices[i * 3 + k]!;
    const a_x = at(indexA, 0),
      a_y = at(indexA, 1),
      a_z = at(indexA, 2);
    const b_x = at(indexB, 0),
      b_y = at(indexB, 1),
      b_z = at(indexB, 2);
    const c_x = at(indexC, 0),
      c_y = at(indexC, 1),
      c_z = at(indexC, 2);
    const d_x = at(indexD, 0),
      d_y = at(indexD, 1),
      d_z = at(indexD, 2);
    if (Math.abs(a_y - b_y) < Math.abs(a_x - b_x)) {
      return [
        new Vector2(a_x, 1 - a_z),
        new Vector2(b_x, 1 - b_z),
        new Vector2(c_x, 1 - c_z),
        new Vector2(d_x, 1 - d_z),
      ];
    }
    return [
      new Vector2(a_y, 1 - a_z),
      new Vector2(b_y, 1 - b_z),
      new Vector2(c_y, 1 - c_z),
      new Vector2(d_y, 1 - d_z),
    ];
  },
};

/** Extrude shape along z (or extrudePath); group 0 caps, group 1 sides; non-indexed, normals via computeVertexNormals. */
export class ExtrudeGeometry extends BufferGeometry {
  override type = 'ExtrudeGeometry';
  parameters: { shapes: Shape | Shape[]; options: ExtrudeGeometryOptions };

  constructor(
    shapes: Shape | Shape[] = new Shape([
      new Vector2(0.5, 0.5),
      new Vector2(-0.5, 0.5),
      new Vector2(-0.5, -0.5),
      new Vector2(0.5, -0.5),
    ]),
    options: ExtrudeGeometryOptions = {},
  ) {
    super();
    this.parameters = { shapes, options };
    const shapeList = Array.isArray(shapes) ? shapes : [shapes];
    const verticesArray: number[] = [];
    const uvArray: number[] = [];
    for (let i = 0, l = shapeList.length; i < l; i++) {
      addExtrudedShape(this, shapeList[i]!, options, verticesArray, uvArray);
    }
    this.setAttribute('position', new Float32BufferAttribute(verticesArray, 3));
    this.setAttribute('uv', new Float32BufferAttribute(uvArray, 2));
    this.computeVertexNormals();
  }

  override copy(source: ExtrudeGeometry): this {
    super.copy(source);
    this.parameters = Object.assign({}, source.parameters);
    return this;
  }
}

/** Merge coincident neighbors (threshold scales with coords), mutates arrays like three. */
function mergeOverlappingPoints(points: Vector2[]): void {
  const THRESHOLD = 1e-10;
  const THRESHOLD_SQ = THRESHOLD * THRESHOLD;
  let prevPos = points[0]!;
  for (let i = 1; i <= points.length; i++) {
    const currentIndex = i % points.length;
    const currentPos = points[currentIndex]!;
    const dx = currentPos.x - prevPos.x;
    const dy = currentPos.y - prevPos.y;
    const distSq = dx * dx + dy * dy;
    const scalingFactorSqrt = Math.max(
      Math.abs(currentPos.x),
      Math.abs(currentPos.y),
      Math.abs(prevPos.x),
      Math.abs(prevPos.y),
    );
    const thresholdSqScaled = THRESHOLD_SQ * scalingFactorSqrt * scalingFactorSqrt;
    if (distSq <= thresholdSqScaled) {
      points.splice(currentIndex, 1);
      i--;
      continue;
    }
    prevPos = currentPos;
  }
}

function scalePt2(pt: Vector2, vec: Vector2 | undefined, size: number): Vector2 {
  if (!vec) console.error('THREE.ExtrudeGeometry: vec does not exist');
  return pt.clone().addScaledVector(vec!, size);
}

/** Bevel direction: offset along adjacent edges to intersection, clamp length to √2. */
function getBevelVec(inPt: Vector2, inPrev: Vector2, inNext: Vector2): Vector2 {
  let v_trans_x: number;
  let v_trans_y: number;
  let shrink_by: number;
  const v_prev_x = inPt.x - inPrev.x;
  const v_prev_y = inPt.y - inPrev.y;
  const v_next_x = inNext.x - inPt.x;
  const v_next_y = inNext.y - inPt.y;
  const v_prev_lensq = v_prev_x * v_prev_x + v_prev_y * v_prev_y;
  const collinear0 = v_prev_x * v_next_y - v_prev_y * v_next_x;

  if (Math.abs(collinear0) > Number.EPSILON) {
    const v_prev_len = Math.sqrt(v_prev_lensq);
    const v_next_len = Math.sqrt(v_next_x * v_next_x + v_next_y * v_next_y);
    const ptPrevShift_x = inPrev.x - v_prev_y / v_prev_len;
    const ptPrevShift_y = inPrev.y + v_prev_x / v_prev_len;
    const ptNextShift_x = inNext.x - v_next_y / v_next_len;
    const ptNextShift_y = inNext.y + v_next_x / v_next_len;
    const sf =
      ((ptNextShift_x - ptPrevShift_x) * v_next_y - (ptNextShift_y - ptPrevShift_y) * v_next_x) /
      (v_prev_x * v_next_y - v_prev_y * v_next_x);
    v_trans_x = ptPrevShift_x + v_prev_x * sf - inPt.x;
    v_trans_y = ptPrevShift_y + v_prev_y * sf - inPt.y;
    const v_trans_lensq = v_trans_x * v_trans_x + v_trans_y * v_trans_y;
    if (v_trans_lensq <= 2) {
      return new Vector2(v_trans_x, v_trans_y);
    }
    shrink_by = Math.sqrt(v_trans_lensq / 2);
  } else {
    let direction_eq = false;
    if (v_prev_x > Number.EPSILON) {
      if (v_next_x > Number.EPSILON) {
        direction_eq = true;
      }
    } else if (v_prev_x < -Number.EPSILON) {
      if (v_next_x < -Number.EPSILON) {
        direction_eq = true;
      }
    } else if (Math.sign(v_prev_y) === Math.sign(v_next_y)) {
      direction_eq = true;
    }
    if (direction_eq) {
      v_trans_x = -v_prev_y;
      v_trans_y = v_prev_x;
      shrink_by = Math.sqrt(v_prev_lensq);
    } else {
      v_trans_x = v_prev_x;
      v_trans_y = v_prev_y;
      shrink_by = Math.sqrt(v_prev_lensq / 2);
    }
  }
  return new Vector2(v_trans_x / shrink_by, v_trans_y / shrink_by);
}

function ringMovements(ring: Vector2[]): Vector2[] {
  const out: Vector2[] = [];
  for (let i = 0, il = ring.length, j = il - 1, k = i + 1; i < il; i++, j++, k++) {
    if (j === il) j = 0;
    if (k === il) k = 0;
    out[i] = getBevelVec(ring[i]!, ring[j]!, ring[k]!);
  }
  return out;
}

function addExtrudedShape(
  scope: ExtrudeGeometry,
  shape: Shape,
  options: ExtrudeGeometryOptions,
  verticesArray: number[],
  uvArray: number[],
): void {
  const placeholder: number[] = [];
  const curveSegments = options.curveSegments !== undefined ? options.curveSegments : 12;
  const steps = options.steps !== undefined ? options.steps : 1;
  const depth = options.depth !== undefined ? options.depth : 1;
  let bevelEnabled = options.bevelEnabled !== undefined ? options.bevelEnabled : true;
  let bevelThickness = options.bevelThickness !== undefined ? options.bevelThickness : 0.2;
  let bevelSize = options.bevelSize !== undefined ? options.bevelSize : bevelThickness - 0.1;
  let bevelOffset = options.bevelOffset !== undefined ? options.bevelOffset : 0;
  let bevelSegments = options.bevelSegments !== undefined ? options.bevelSegments : 3;
  const extrudePath = options.extrudePath;
  const uvgen = options.UVGenerator !== undefined ? options.UVGenerator : WorldUVGenerator;

  let extrudePts: Vector3[] = [];
  let extrudeByPath = false;
  let splineTube: ReturnType<Curve<Vector3>['computeFrenetFrames']> | undefined;
  const binormal = new Vector3();
  const normal = new Vector3();
  const position2 = new Vector3();

  if (extrudePath) {
    extrudePts = extrudePath.getSpacedPoints(steps);
    extrudeByPath = true;
    // Bevel not supported along extrude path (same as three)
    bevelEnabled = false;
    splineTube = extrudePath.computeFrenetFrames(steps, false);
  }

  if (!bevelEnabled) {
    bevelSegments = 0;
    bevelThickness = 0;
    bevelSize = 0;
    bevelOffset = 0;
  }

  const shapePoints = shape.extractPoints(curveSegments);
  let vertices = shapePoints.shape;
  const holes = shapePoints.holes;
  const reverse = !ShapeUtils.isClockWise(vertices);
  if (reverse) {
    vertices = vertices.reverse();
    for (let h = 0, hl = holes.length; h < hl; h++) {
      const ahole = holes[h]!;
      if (ShapeUtils.isClockWise(ahole)) {
        holes[h] = ahole.reverse();
      }
    }
  }

  mergeOverlappingPoints(vertices);
  holes.forEach(mergeOverlappingPoints);

  const numHoles = holes.length;
  const contour = vertices;
  for (let h = 0; h < numHoles; h++) {
    vertices = vertices.concat(holes[h]!);
  }

  const vlen = vertices.length;

  const v = (x: number, y: number, z: number): void => {
    placeholder.push(x, y, z);
  };

  const contourMovements = ringMovements(contour);
  const holesMovements: Vector2[][] = [];
  let verticesMovements = contourMovements.concat();
  for (let h = 0; h < numHoles; h++) {
    const oneHoleMovements = ringMovements(holes[h]!);
    holesMovements.push(oneHoleMovements);
    verticesMovements = verticesMovements.concat(oneHoleMovements);
  }

  let faces: number[][];
  if (bevelSegments === 0) {
    faces = ShapeUtils.triangulateShape(contour, holes);
  } else {
    const contractedContourVertices: Vector2[] = [];
    const expandedHoleVertices: Vector2[][] = [];
    for (let b = 0; b < bevelSegments; b++) {
      const t = b / bevelSegments;
      const z = bevelThickness * Math.cos((t * Math.PI) / 2);
      const bs = bevelSize * Math.sin((t * Math.PI) / 2) + bevelOffset;
      for (let i = 0, il = contour.length; i < il; i++) {
        const vert = scalePt2(contour[i]!, contourMovements[i], bs);
        v(vert.x, vert.y, -z);
        if (t === 0) contractedContourVertices.push(vert);
      }
      for (let h = 0; h < numHoles; h++) {
        const ahole = holes[h]!;
        const oneHoleMovements = holesMovements[h]!;
        const oneHoleVertices: Vector2[] = [];
        for (let i = 0, il = ahole.length; i < il; i++) {
          const vert = scalePt2(ahole[i]!, oneHoleMovements[i], bs);
          v(vert.x, vert.y, -z);
          if (t === 0) oneHoleVertices.push(vert);
        }
        if (t === 0) expandedHoleVertices.push(oneHoleVertices);
      }
    }
    faces = ShapeUtils.triangulateShape(contractedContourVertices, expandedHoleVertices);
  }

  const flen = faces.length;
  const bs = bevelSize + bevelOffset;

  // Bottom (layer 0)
  for (let i = 0; i < vlen; i++) {
    const vert = bevelEnabled ? scalePt2(vertices[i]!, verticesMovements[i], bs) : vertices[i]!;
    if (!extrudeByPath) {
      v(vert.x, vert.y, 0);
    } else {
      normal.copy(splineTube!.normals[0]!).multiplyScalar(vert.x);
      binormal.copy(splineTube!.binormals[0]!).multiplyScalar(vert.y);
      position2.copy(extrudePts[0]!).add(normal).add(binormal);
      v(position2.x, position2.y, position2.z);
    }
  }

  for (let s = 1; s <= steps; s++) {
    for (let i = 0; i < vlen; i++) {
      const vert = bevelEnabled ? scalePt2(vertices[i]!, verticesMovements[i], bs) : vertices[i]!;
      if (!extrudeByPath) {
        v(vert.x, vert.y, (depth / steps) * s);
      } else {
        normal.copy(splineTube!.normals[s]!).multiplyScalar(vert.x);
        binormal.copy(splineTube!.binormals[s]!).multiplyScalar(vert.y);
        position2.copy(extrudePts[s]!).add(normal).add(binormal);
        v(position2.x, position2.y, position2.z);
      }
    }
  }

  for (let b = bevelSegments - 1; b >= 0; b--) {
    const t = b / bevelSegments;
    const z = bevelThickness * Math.cos((t * Math.PI) / 2);
    const bsb = bevelSize * Math.sin((t * Math.PI) / 2) + bevelOffset;
    for (let i = 0, il = contour.length; i < il; i++) {
      const vert = scalePt2(contour[i]!, contourMovements[i], bsb);
      v(vert.x, vert.y, depth + z);
    }
    for (let h = 0, hl = holes.length; h < hl; h++) {
      const ahole = holes[h]!;
      const oneHoleMovements = holesMovements[h]!;
      for (let i = 0, il = ahole.length; i < il; i++) {
        const vert = scalePt2(ahole[i]!, oneHoleMovements[i], bsb);
        if (!extrudeByPath) {
          v(vert.x, vert.y, depth + z);
        } else {
          v(vert.x, vert.y + extrudePts[steps - 1]!.y, extrudePts[steps - 1]!.x + z);
        }
      }
    }
  }

  const addVertex = (index: number): void => {
    verticesArray.push(
      placeholder[index * 3]!,
      placeholder[index * 3 + 1]!,
      placeholder[index * 3 + 2]!,
    );
  };
  const addUV = (vector2: Vector2): void => {
    uvArray.push(vector2.x, vector2.y);
  };
  const f3 = (a: number, b: number, c: number): void => {
    addVertex(a);
    addVertex(b);
    addVertex(c);
    const nextIndex = verticesArray.length / 3;
    const uvs = uvgen.generateTopUV(
      scope,
      verticesArray,
      nextIndex - 3,
      nextIndex - 2,
      nextIndex - 1,
    );
    addUV(uvs[0]!);
    addUV(uvs[1]!);
    addUV(uvs[2]!);
  };
  const f4 = (a: number, b: number, c: number, d: number): void => {
    addVertex(a);
    addVertex(b);
    addVertex(d);
    addVertex(b);
    addVertex(c);
    addVertex(d);
    const nextIndex = verticesArray.length / 3;
    const uvs = uvgen.generateSideWallUV(
      scope,
      verticesArray,
      nextIndex - 6,
      nextIndex - 3,
      nextIndex - 2,
      nextIndex - 1,
    );
    addUV(uvs[0]!);
    addUV(uvs[1]!);
    addUV(uvs[3]!);
    addUV(uvs[1]!);
    addUV(uvs[2]!);
    addUV(uvs[3]!);
  };

  const sidewalls = (ring: Vector2[], layeroffset: number): void => {
    let i = ring.length;
    while (--i >= 0) {
      const j = i;
      let k = i - 1;
      if (k < 0) k = ring.length - 1;
      for (let s = 0, sl = steps + bevelSegments * 2; s < sl; s++) {
        const slen1 = vlen * s;
        const slen2 = vlen * (s + 1);
        const a = layeroffset + j + slen1;
        const b = layeroffset + k + slen1;
        const c = layeroffset + k + slen2;
        const d = layeroffset + j + slen2;
        f4(a, b, c, d);
      }
    }
  };

  // Top and bottom caps
  {
    const start = verticesArray.length / 3;
    if (bevelEnabled) {
      let offset = 0;
      for (let i = 0; i < flen; i++) {
        const face = faces[i]!;
        f3(face[2]! + offset, face[1]! + offset, face[0]! + offset);
      }
      offset = vlen * (steps + bevelSegments * 2);
      for (let i = 0; i < flen; i++) {
        const face = faces[i]!;
        f3(face[0]! + offset, face[1]! + offset, face[2]! + offset);
      }
    } else {
      for (let i = 0; i < flen; i++) {
        const face = faces[i]!;
        f3(face[2]!, face[1]!, face[0]!);
      }
      for (let i = 0; i < flen; i++) {
        const face = faces[i]!;
        f3(face[0]! + vlen * steps, face[1]! + vlen * steps, face[2]! + vlen * steps);
      }
    }
    scope.addGroup(start, verticesArray.length / 3 - start, 0);
  }

  // Side walls
  {
    const start = verticesArray.length / 3;
    let layeroffset = 0;
    sidewalls(contour, layeroffset);
    layeroffset += contour.length;
    for (let h = 0, hl = holes.length; h < hl; h++) {
      const ahole = holes[h]!;
      sidewalls(ahole, layeroffset);
      layeroffset += ahole.length;
    }
    scope.addGroup(start, verticesArray.length / 3 - start, 1);
  }
}

// ---------- TubeGeometry ----------

/** Tube along 3D curve; tangents/normals/binormals from computeFrenetFrames, exposed on instance like three. */
export class TubeGeometry extends BufferGeometry {
  override type = 'TubeGeometry';
  parameters: {
    path: Curve<Vector3>;
    tubularSegments: number;
    radius: number;
    radialSegments: number;
    closed: boolean;
  };
  tangents: Vector3[];
  normals: Vector3[];
  binormals: Vector3[];

  constructor(
    path: Curve<Vector3> = new QuadraticBezierCurve3(
      new Vector3(-1, -1, 0),
      new Vector3(-1, 1, 0),
      new Vector3(1, 1, 0),
    ),
    tubularSegments = 64,
    radius = 1,
    radialSegments = 8,
    closed = false,
  ) {
    super();
    this.parameters = { path, tubularSegments, radius, radialSegments, closed };

    const frames = path.computeFrenetFrames(tubularSegments, closed);
    this.tangents = frames.tangents;
    this.normals = frames.normals;
    this.binormals = frames.binormals;

    const vertex = new Vector3();
    const normal = new Vector3();
    let P = new Vector3();
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const generateSegment = (i: number): void => {
      P = path.getPointAt(i / tubularSegments, P);
      const N = frames.normals[i]!;
      const B = frames.binormals[i]!;
      for (let j = 0; j <= radialSegments; j++) {
        const angle = (j / radialSegments) * Math.PI * 2;
        const sin = Math.sin(angle);
        const cos = -Math.cos(angle);
        normal.x = cos * N.x + sin * B.x;
        normal.y = cos * N.y + sin * B.y;
        normal.z = cos * N.z + sin * B.z;
        normal.normalize();
        normals.push(normal.x, normal.y, normal.z);
        vertex.x = P.x + radius * normal.x;
        vertex.y = P.y + radius * normal.y;
        vertex.z = P.z + radius * normal.z;
        vertices.push(vertex.x, vertex.y, vertex.z);
      }
    };

    for (let i = 0; i < tubularSegments; i++) {
      generateSegment(i);
    }
    // Closed loop: last ring reuses ring 0 positions but uv stays 1 (seam needs distinct verts)
    generateSegment(closed === false ? tubularSegments : 0);

    for (let i = 0; i <= tubularSegments; i++) {
      for (let j = 0; j <= radialSegments; j++) {
        uvs.push(i / tubularSegments, j / radialSegments);
      }
    }

    for (let j = 1; j <= tubularSegments; j++) {
      for (let i = 1; i <= radialSegments; i++) {
        const a = (radialSegments + 1) * (j - 1) + (i - 1);
        const b = (radialSegments + 1) * j + (i - 1);
        const c = (radialSegments + 1) * j + i;
        const d = (radialSegments + 1) * (j - 1) + i;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    this.setIndex(indices);
    this.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  }

  override copy(source: TubeGeometry): this {
    super.copy(source);
    this.parameters = Object.assign({}, source.parameters);
    return this;
  }
}
