// Ported from three.js r180 src/geometries/ (MIT License, Copyright © 2010-2025 three.js authors).
// Vertex/normal/uv/index/group generation order matches three line-by-line—legacy game mutates vertices by index.
import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
} from './stubs';
import { MathUtils, Vector2, Vector3 } from './vector';

/**
 * Like three setIndex: Uint32 only if any index >= 65535 else Uint16.
 * Do not pass array straight to shim setIndex—it picks type by length not max index.
 */
const indexAttribute = (indices: number[]): BufferAttribute => {
  for (let i = indices.length - 1; i >= 0; i -= 1) {
    if ((indices[i] as number) >= 65535) {
      return new Uint32BufferAttribute(indices, 1);
    }
  }
  return new Uint16BufferAttribute(indices, 1);
};

const setBuffers = (
  geo: BufferGeometry,
  indices: number[],
  vertices: number[],
  normals: number[],
  uvs: number[],
): void => {
  geo.setIndex(indexAttribute(indices));
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
};

export interface PlaneGeometryParameters {
  width: number;
  height: number;
  widthSegments: number;
  heightSegments: number;
}

/** three r180 PlaneGeometry。 */
export class PlaneGeometry extends BufferGeometry {
  parameters: PlaneGeometryParameters;

  constructor(width = 1, height = 1, widthSegments = 1, heightSegments = 1) {
    super();
    this.type = 'PlaneGeometry';
    this.parameters = { width, height, widthSegments, heightSegments };

    const widthHalf = width / 2;
    const heightHalf = height / 2;
    const gridX = Math.floor(widthSegments);
    const gridY = Math.floor(heightSegments);
    const gridX1 = gridX + 1;
    const gridY1 = gridY + 1;
    const segmentWidth = width / gridX;
    const segmentHeight = height / gridY;

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    for (let iy = 0; iy < gridY1; iy++) {
      const y = iy * segmentHeight - heightHalf;
      for (let ix = 0; ix < gridX1; ix++) {
        const x = ix * segmentWidth - widthHalf;
        vertices.push(x, -y, 0);
        normals.push(0, 0, 1);
        uvs.push(ix / gridX);
        uvs.push(1 - iy / gridY);
      }
    }
    for (let iy = 0; iy < gridY; iy++) {
      for (let ix = 0; ix < gridX; ix++) {
        const a = ix + gridX1 * iy;
        const b = ix + gridX1 * (iy + 1);
        const c = ix + 1 + gridX1 * (iy + 1);
        const d = ix + 1 + gridX1 * iy;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: PlaneGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface BoxGeometryParameters {
  width: number;
  height: number;
  depth: number;
  widthSegments: number;
  heightSegments: number;
  depthSegments: number;
}

type Axis = 'x' | 'y' | 'z';

/** three r180 BoxGeometry: faces px nx py ny pz nz in order, one group each. */
export class BoxGeometry extends BufferGeometry {
  parameters: BoxGeometryParameters;

  constructor(
    width = 1,
    height = 1,
    depth = 1,
    widthSegments = 1,
    heightSegments = 1,
    depthSegments = 1,
  ) {
    super();
    this.type = 'BoxGeometry';
    this.parameters = { width, height, depth, widthSegments, heightSegments, depthSegments };

    widthSegments = Math.floor(widthSegments);
    heightSegments = Math.floor(heightSegments);
    depthSegments = Math.floor(depthSegments);

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    let numberOfVertices = 0;
    let groupStart = 0;

    const buildPlane = (
      u: Axis,
      v: Axis,
      w: Axis,
      udir: number,
      vdir: number,
      planeWidth: number,
      planeHeight: number,
      planeDepth: number,
      gridX: number,
      gridY: number,
      materialIndex: number,
    ): void => {
      const segmentWidth = planeWidth / gridX;
      const segmentHeight = planeHeight / gridY;
      const widthHalf = planeWidth / 2;
      const heightHalf = planeHeight / 2;
      const depthHalf = planeDepth / 2;
      const gridX1 = gridX + 1;
      const gridY1 = gridY + 1;
      let vertexCounter = 0;
      let groupCount = 0;
      const vector = new Vector3();

      for (let iy = 0; iy < gridY1; iy++) {
        const y = iy * segmentHeight - heightHalf;
        for (let ix = 0; ix < gridX1; ix++) {
          const x = ix * segmentWidth - widthHalf;
          vector[u] = x * udir;
          vector[v] = y * vdir;
          vector[w] = depthHalf;
          vertices.push(vector.x, vector.y, vector.z);
          vector[u] = 0;
          vector[v] = 0;
          vector[w] = planeDepth > 0 ? 1 : -1;
          normals.push(vector.x, vector.y, vector.z);
          uvs.push(ix / gridX);
          uvs.push(1 - iy / gridY);
          vertexCounter += 1;
        }
      }
      for (let iy = 0; iy < gridY; iy++) {
        for (let ix = 0; ix < gridX; ix++) {
          const a = numberOfVertices + ix + gridX1 * iy;
          const b = numberOfVertices + ix + gridX1 * (iy + 1);
          const c = numberOfVertices + (ix + 1) + gridX1 * (iy + 1);
          const d = numberOfVertices + (ix + 1) + gridX1 * iy;
          indices.push(a, b, d);
          indices.push(b, c, d);
          groupCount += 6;
        }
      }
      this.addGroup(groupStart, groupCount, materialIndex);
      groupStart += groupCount;
      numberOfVertices += vertexCounter;
    };

    buildPlane('z', 'y', 'x', -1, -1, depth, height, width, depthSegments, heightSegments, 0);
    buildPlane('z', 'y', 'x', 1, -1, depth, height, -width, depthSegments, heightSegments, 1);
    buildPlane('x', 'z', 'y', 1, 1, width, depth, height, widthSegments, depthSegments, 2);
    buildPlane('x', 'z', 'y', 1, -1, width, depth, -height, widthSegments, depthSegments, 3);
    buildPlane('x', 'y', 'z', 1, -1, width, height, depth, widthSegments, heightSegments, 4);
    buildPlane('x', 'y', 'z', -1, -1, width, height, -depth, widthSegments, heightSegments, 5);

    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: BoxGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface SphereGeometryParameters {
  radius: number;
  widthSegments: number;
  heightSegments: number;
  phiStart: number;
  phiLength: number;
  thetaStart: number;
  thetaLength: number;
}

/** three r180 SphereGeometry。 */
export class SphereGeometry extends BufferGeometry {
  parameters: SphereGeometryParameters;

  constructor(
    radius = 1,
    widthSegments = 32,
    heightSegments = 16,
    phiStart = 0,
    phiLength = Math.PI * 2,
    thetaStart = 0,
    thetaLength = Math.PI,
  ) {
    super();
    this.type = 'SphereGeometry';
    this.parameters = {
      radius,
      widthSegments,
      heightSegments,
      phiStart,
      phiLength,
      thetaStart,
      thetaLength,
    };

    widthSegments = Math.max(3, Math.floor(widthSegments));
    heightSegments = Math.max(2, Math.floor(heightSegments));
    const thetaEnd = Math.min(thetaStart + thetaLength, Math.PI);

    let index = 0;
    const grid: number[][] = [];
    const vertex = new Vector3();
    const normal = new Vector3();
    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    for (let iy = 0; iy <= heightSegments; iy++) {
      const verticesRow: number[] = [];
      const v = iy / heightSegments;
      // Nudge pole ring uv inward by half a texel
      let uOffset = 0;
      if (iy === 0 && thetaStart === 0) {
        uOffset = 0.5 / widthSegments;
      } else if (iy === heightSegments && thetaEnd === Math.PI) {
        uOffset = -0.5 / widthSegments;
      }
      for (let ix = 0; ix <= widthSegments; ix++) {
        const u = ix / widthSegments;
        vertex.x =
          -radius * Math.cos(phiStart + u * phiLength) * Math.sin(thetaStart + v * thetaLength);
        vertex.y = radius * Math.cos(thetaStart + v * thetaLength);
        vertex.z =
          radius * Math.sin(phiStart + u * phiLength) * Math.sin(thetaStart + v * thetaLength);
        vertices.push(vertex.x, vertex.y, vertex.z);
        normal.copy(vertex).normalize();
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(u + uOffset, 1 - v);
        verticesRow.push(index++);
      }
      grid.push(verticesRow);
    }
    for (let iy = 0; iy < heightSegments; iy++) {
      for (let ix = 0; ix < widthSegments; ix++) {
        const a = grid[iy]![ix + 1]!;
        const b = grid[iy]![ix]!;
        const c = grid[iy + 1]![ix]!;
        const d = grid[iy + 1]![ix + 1]!;
        if (iy !== 0 || thetaStart > 0) indices.push(a, b, d);
        if (iy !== heightSegments - 1 || thetaEnd < Math.PI) indices.push(b, c, d);
      }
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: SphereGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface CylinderGeometryParameters {
  radiusTop: number;
  radiusBottom: number;
  height: number;
  radialSegments: number;
  heightSegments: number;
  openEnded: boolean;
  thetaStart: number;
  thetaLength: number;
}

/** three r180 CylinderGeometry: group 0 side, 1 top, 2 bottom. Type param lets ConeGeometry change parameters shape. */
export class CylinderGeometry<
  P extends object = CylinderGeometryParameters,
> extends BufferGeometry {
  parameters: P;

  constructor(
    radiusTop = 1,
    radiusBottom = 1,
    height = 1,
    radialSegments = 32,
    heightSegments = 1,
    openEnded = false,
    thetaStart = 0,
    thetaLength = Math.PI * 2,
  ) {
    super();
    this.type = 'CylinderGeometry';
    const params: CylinderGeometryParameters = {
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      heightSegments,
      openEnded,
      thetaStart,
      thetaLength,
    };
    this.parameters = params as unknown as P;

    radialSegments = Math.floor(radialSegments);
    heightSegments = Math.floor(heightSegments);

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    let index = 0;
    const indexArray: number[][] = [];
    const halfHeight = height / 2;
    let groupStart = 0;

    const generateTorso = (): void => {
      const normal = new Vector3();
      const vertex = new Vector3();
      let groupCount = 0;
      const slope = (radiusBottom - radiusTop) / height;

      for (let y = 0; y <= heightSegments; y++) {
        const indexRow: number[] = [];
        const v = y / heightSegments;
        const radius = v * (radiusBottom - radiusTop) + radiusTop;
        for (let x = 0; x <= radialSegments; x++) {
          const u = x / radialSegments;
          const theta = u * thetaLength + thetaStart;
          const sinTheta = Math.sin(theta);
          const cosTheta = Math.cos(theta);
          vertex.x = radius * sinTheta;
          vertex.y = -v * height + halfHeight;
          vertex.z = radius * cosTheta;
          vertices.push(vertex.x, vertex.y, vertex.z);
          normal.set(sinTheta, slope, cosTheta).normalize();
          normals.push(normal.x, normal.y, normal.z);
          uvs.push(u, 1 - v);
          indexRow.push(index++);
        }
        indexArray.push(indexRow);
      }
      for (let x = 0; x < radialSegments; x++) {
        for (let y = 0; y < heightSegments; y++) {
          const a = indexArray[y]![x]!;
          const b = indexArray[y + 1]![x]!;
          const c = indexArray[y + 1]![x + 1]!;
          const d = indexArray[y]![x + 1]!;
          if (radiusTop > 0 || y !== 0) {
            indices.push(a, b, d);
            groupCount += 3;
          }
          if (radiusBottom > 0 || y !== heightSegments - 1) {
            indices.push(b, c, d);
            groupCount += 3;
          }
        }
      }
      this.addGroup(groupStart, groupCount, 0);
      groupStart += groupCount;
    };

    const generateCap = (top: boolean): void => {
      const centerIndexStart = index;
      const uv = new Vector2();
      const vertex = new Vector3();
      let groupCount = 0;
      const radius = top ? radiusTop : radiusBottom;
      const sign = top ? 1 : -1;

      // One center vertex per sector so uv does not pinch at center
      for (let x = 1; x <= radialSegments; x++) {
        vertices.push(0, halfHeight * sign, 0);
        normals.push(0, sign, 0);
        uvs.push(0.5, 0.5);
        index++;
      }
      const centerIndexEnd = index;
      for (let x = 0; x <= radialSegments; x++) {
        const u = x / radialSegments;
        const theta = u * thetaLength + thetaStart;
        const cosTheta = Math.cos(theta);
        const sinTheta = Math.sin(theta);
        vertex.x = radius * sinTheta;
        vertex.y = halfHeight * sign;
        vertex.z = radius * cosTheta;
        vertices.push(vertex.x, vertex.y, vertex.z);
        normals.push(0, sign, 0);
        uv.x = cosTheta * 0.5 + 0.5;
        uv.y = sinTheta * 0.5 * sign + 0.5;
        uvs.push(uv.x, uv.y);
        index++;
      }
      for (let x = 0; x < radialSegments; x++) {
        const c = centerIndexStart + x;
        const i = centerIndexEnd + x;
        if (top) {
          indices.push(i, i + 1, c);
        } else {
          indices.push(i + 1, i, c);
        }
        groupCount += 3;
      }
      this.addGroup(groupStart, groupCount, top ? 1 : 2);
      groupStart += groupCount;
    };

    generateTorso();
    if (openEnded === false) {
      if (radiusTop > 0) generateCap(true);
      if (radiusBottom > 0) generateCap(false);
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: CylinderGeometry<P>): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface ConeGeometryParameters {
  radius: number;
  height: number;
  radialSegments: number;
  heightSegments: number;
  openEnded: boolean;
  thetaStart: number;
  thetaLength: number;
}

/** three r180 ConeGeometry: cylinder with top radius 0. */
export class ConeGeometry extends CylinderGeometry<ConeGeometryParameters> {
  constructor(
    radius = 1,
    height = 1,
    radialSegments = 32,
    heightSegments = 1,
    openEnded = false,
    thetaStart = 0,
    thetaLength = Math.PI * 2,
  ) {
    super(0, radius, height, radialSegments, heightSegments, openEnded, thetaStart, thetaLength);
    this.type = 'ConeGeometry';
    this.parameters = {
      radius,
      height,
      radialSegments,
      heightSegments,
      openEnded,
      thetaStart,
      thetaLength,
    };
  }
}

export interface CircleGeometryParameters {
  radius: number;
  segments: number;
  thetaStart: number;
  thetaLength: number;
}

/** three r180 CircleGeometry。 */
export class CircleGeometry extends BufferGeometry {
  parameters: CircleGeometryParameters;

  constructor(radius = 1, segments = 32, thetaStart = 0, thetaLength = Math.PI * 2) {
    super();
    this.type = 'CircleGeometry';
    this.parameters = { radius, segments, thetaStart, thetaLength };

    segments = Math.max(3, segments);

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const vertex = new Vector3();
    const uv = new Vector2();

    vertices.push(0, 0, 0);
    normals.push(0, 0, 1);
    uvs.push(0.5, 0.5);
    for (let s = 0, i = 3; s <= segments; s++, i += 3) {
      const segment = thetaStart + (s / segments) * thetaLength;
      vertex.x = radius * Math.cos(segment);
      vertex.y = radius * Math.sin(segment);
      vertices.push(vertex.x, vertex.y, vertex.z);
      normals.push(0, 0, 1);
      uv.x = ((vertices[i] as number) / radius + 1) / 2;
      uv.y = ((vertices[i + 1] as number) / radius + 1) / 2;
      uvs.push(uv.x, uv.y);
    }
    for (let i = 1; i <= segments; i++) {
      indices.push(i, i + 1, 0);
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: CircleGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface RingGeometryParameters {
  innerRadius: number;
  outerRadius: number;
  thetaSegments: number;
  phiSegments: number;
  thetaStart: number;
  thetaLength: number;
}

/** three r180 RingGeometry。 */
export class RingGeometry extends BufferGeometry {
  parameters: RingGeometryParameters;

  constructor(
    innerRadius = 0.5,
    outerRadius = 1,
    thetaSegments = 32,
    phiSegments = 1,
    thetaStart = 0,
    thetaLength = Math.PI * 2,
  ) {
    super();
    this.type = 'RingGeometry';
    this.parameters = {
      innerRadius,
      outerRadius,
      thetaSegments,
      phiSegments,
      thetaStart,
      thetaLength,
    };

    thetaSegments = Math.max(3, thetaSegments);
    phiSegments = Math.max(1, phiSegments);

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    let radius = innerRadius;
    const radiusStep = (outerRadius - innerRadius) / phiSegments;
    const vertex = new Vector3();
    const uv = new Vector2();

    for (let j = 0; j <= phiSegments; j++) {
      for (let i = 0; i <= thetaSegments; i++) {
        const segment = thetaStart + (i / thetaSegments) * thetaLength;
        vertex.x = radius * Math.cos(segment);
        vertex.y = radius * Math.sin(segment);
        vertices.push(vertex.x, vertex.y, vertex.z);
        normals.push(0, 0, 1);
        uv.x = (vertex.x / outerRadius + 1) / 2;
        uv.y = (vertex.y / outerRadius + 1) / 2;
        uvs.push(uv.x, uv.y);
      }
      radius += radiusStep;
    }
    for (let j = 0; j < phiSegments; j++) {
      const thetaSegmentLevel = j * (thetaSegments + 1);
      for (let i = 0; i < thetaSegments; i++) {
        const segment = i + thetaSegmentLevel;
        const a = segment;
        const b = segment + thetaSegments + 1;
        const c = segment + thetaSegments + 2;
        const d = segment + 1;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: RingGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface TorusGeometryParameters {
  radius: number;
  tube: number;
  radialSegments: number;
  tubularSegments: number;
  arc: number;
}

/** three r180 TorusGeometry。 */
export class TorusGeometry extends BufferGeometry {
  parameters: TorusGeometryParameters;

  constructor(
    radius = 1,
    tube = 0.4,
    radialSegments = 12,
    tubularSegments = 48,
    arc = Math.PI * 2,
  ) {
    super();
    this.type = 'TorusGeometry';
    this.parameters = { radius, tube, radialSegments, tubularSegments, arc };

    radialSegments = Math.floor(radialSegments);
    tubularSegments = Math.floor(tubularSegments);

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const center = new Vector3();
    const vertex = new Vector3();
    const normal = new Vector3();

    for (let j = 0; j <= radialSegments; j++) {
      for (let i = 0; i <= tubularSegments; i++) {
        const u = (i / tubularSegments) * arc;
        const v = (j / radialSegments) * Math.PI * 2;
        vertex.x = (radius + tube * Math.cos(v)) * Math.cos(u);
        vertex.y = (radius + tube * Math.cos(v)) * Math.sin(u);
        vertex.z = tube * Math.sin(v);
        vertices.push(vertex.x, vertex.y, vertex.z);
        center.x = radius * Math.cos(u);
        center.y = radius * Math.sin(u);
        normal.subVectors(vertex, center).normalize();
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(i / tubularSegments);
        uvs.push(j / radialSegments);
      }
    }
    for (let j = 1; j <= radialSegments; j++) {
      for (let i = 1; i <= tubularSegments; i++) {
        const a = (tubularSegments + 1) * j + i - 1;
        const b = (tubularSegments + 1) * (j - 1) + i - 1;
        const c = (tubularSegments + 1) * (j - 1) + i;
        const d = (tubularSegments + 1) * j + i;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: TorusGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface CapsuleGeometryParameters {
  radius: number;
  height: number;
  capSegments: number;
  radialSegments: number;
  heightSegments: number;
}

/** three r180 CapsuleGeometry (native r180, not Lathe-based). */
export class CapsuleGeometry extends BufferGeometry {
  parameters: CapsuleGeometryParameters;

  constructor(radius = 1, height = 1, capSegments = 4, radialSegments = 8, heightSegments = 1) {
    super();
    this.type = 'CapsuleGeometry';
    this.parameters = { radius, height, capSegments, radialSegments, heightSegments };

    height = Math.max(0, height);
    capSegments = Math.max(1, Math.floor(capSegments));
    radialSegments = Math.max(3, Math.floor(radialSegments));
    heightSegments = Math.max(1, Math.floor(heightSegments));

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    const halfHeight = height / 2;
    const capArcLength = (Math.PI / 2) * radius;
    const cylinderPartLength = height;
    const totalArcLength = 2 * capArcLength + cylinderPartLength;
    const numVerticalSegments = capSegments * 2 + heightSegments;
    const verticesPerRow = radialSegments + 1;
    const normal = new Vector3();
    const vertex = new Vector3();

    for (let iy = 0; iy <= numVerticalSegments; iy++) {
      let currentArcLength = 0;
      let profileY = 0;
      let profileRadius = 0;
      let normalYComponent = 0;

      if (iy <= capSegments) {
        const segmentProgress = iy / capSegments;
        const angle = (segmentProgress * Math.PI) / 2;
        profileY = -halfHeight - radius * Math.cos(angle);
        profileRadius = radius * Math.sin(angle);
        normalYComponent = -radius * Math.cos(angle);
        currentArcLength = segmentProgress * capArcLength;
      } else if (iy <= capSegments + heightSegments) {
        const segmentProgress = (iy - capSegments) / heightSegments;
        profileY = -halfHeight + segmentProgress * height;
        profileRadius = radius;
        normalYComponent = 0;
        currentArcLength = capArcLength + segmentProgress * cylinderPartLength;
      } else {
        const segmentProgress = (iy - capSegments - heightSegments) / capSegments;
        const angle = (segmentProgress * Math.PI) / 2;
        profileY = halfHeight + radius * Math.sin(angle);
        profileRadius = radius * Math.cos(angle);
        normalYComponent = radius * Math.sin(angle);
        currentArcLength = capArcLength + cylinderPartLength + segmentProgress * capArcLength;
      }

      const v = Math.max(0, Math.min(1, currentArcLength / totalArcLength));
      let uOffset = 0;
      if (iy === 0) {
        uOffset = 0.5 / radialSegments;
      } else if (iy === numVerticalSegments) {
        uOffset = -0.5 / radialSegments;
      }

      for (let ix = 0; ix <= radialSegments; ix++) {
        const u = ix / radialSegments;
        const theta = u * Math.PI * 2;
        const sinTheta = Math.sin(theta);
        const cosTheta = Math.cos(theta);
        vertex.x = -profileRadius * cosTheta;
        vertex.y = profileY;
        vertex.z = profileRadius * sinTheta;
        vertices.push(vertex.x, vertex.y, vertex.z);
        normal.set(-profileRadius * cosTheta, normalYComponent, profileRadius * sinTheta);
        normal.normalize();
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(u + uOffset, v);
      }

      if (iy > 0) {
        const prevIndexRow = (iy - 1) * verticesPerRow;
        for (let ix = 0; ix < radialSegments; ix++) {
          const i1 = prevIndexRow + ix;
          const i2 = prevIndexRow + ix + 1;
          const i3 = iy * verticesPerRow + ix;
          const i4 = iy * verticesPerRow + ix + 1;
          indices.push(i1, i2, i3);
          indices.push(i2, i4, i3);
        }
      }
    }
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: CapsuleGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface LatheGeometryParameters {
  points: ArrayLike<{ x: number; y: number }>;
  segments: number;
  phiStart: number;
  phiLength: number;
}

/** three r180 LatheGeometry: revolve XY profile about Y. */
export class LatheGeometry extends BufferGeometry {
  parameters: LatheGeometryParameters;

  constructor(
    points: ArrayLike<{ x: number; y: number }> = [
      new Vector2(0, -0.5),
      new Vector2(0.5, 0),
      new Vector2(0, 0.5),
    ],
    segments = 12,
    phiStart = 0,
    phiLength = Math.PI * 2,
  ) {
    super();
    this.type = 'LatheGeometry';
    this.parameters = { points, segments, phiStart, phiLength };

    segments = Math.floor(segments);
    phiLength = MathUtils.clamp(phiLength, 0, Math.PI * 2);

    const indices: number[] = [];
    const vertices: number[] = [];
    const uvs: number[] = [];
    const initNormals: number[] = [];
    const normals: number[] = [];
    const inverseSegments = 1.0 / segments;
    const vertex = new Vector3();
    const uv = new Vector2();
    const normal = new Vector3();
    const curNormal = new Vector3();
    const prevNormal = new Vector3();
    let dx = 0;
    let dy = 0;
    const last = points.length - 1;
    const pt = (j: number): { x: number; y: number } => points[j] as { x: number; y: number };

    // Profile point normals (average of adjacent segments), rotated about Y
    for (let j = 0; j <= last; j++) {
      if (j === 0) {
        dx = pt(j + 1).x - pt(j).x;
        dy = pt(j + 1).y - pt(j).y;
        normal.x = dy * 1.0;
        normal.y = -dx;
        normal.z = dy * 0.0;
        prevNormal.copy(normal);
        normal.normalize();
        initNormals.push(normal.x, normal.y, normal.z);
      } else if (j === last) {
        initNormals.push(prevNormal.x, prevNormal.y, prevNormal.z);
      } else {
        dx = pt(j + 1).x - pt(j).x;
        dy = pt(j + 1).y - pt(j).y;
        normal.x = dy * 1.0;
        normal.y = -dx;
        normal.z = dy * 0.0;
        curNormal.copy(normal);
        normal.x += prevNormal.x;
        normal.y += prevNormal.y;
        normal.z += prevNormal.z;
        normal.normalize();
        initNormals.push(normal.x, normal.y, normal.z);
        prevNormal.copy(curNormal);
      }
    }

    for (let i = 0; i <= segments; i++) {
      const phi = phiStart + i * inverseSegments * phiLength;
      const sin = Math.sin(phi);
      const cos = Math.cos(phi);
      for (let j = 0; j <= last; j++) {
        vertex.x = pt(j).x * sin;
        vertex.y = pt(j).y;
        vertex.z = pt(j).x * cos;
        vertices.push(vertex.x, vertex.y, vertex.z);
        uv.x = i / segments;
        uv.y = j / last;
        uvs.push(uv.x, uv.y);
        const x = (initNormals[3 * j] as number) * sin;
        const y = initNormals[3 * j + 1] as number;
        const z = (initNormals[3 * j] as number) * cos;
        normals.push(x, y, z);
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < last; j++) {
        const base = j + i * points.length;
        const a = base;
        const b = base + points.length;
        const c = base + points.length + 1;
        const d = base + 1;
        indices.push(a, b, d);
        indices.push(c, d, b);
      }
    }

    // three sets uv before normal here; attribute key order matches
    this.setIndex(indexAttribute(indices));
    this.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  }

  override copy(source: LatheGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

export interface PolyhedronGeometryParameters {
  vertices: number[];
  indices: number[];
  radius: number;
  detail: number;
}

export interface PolyhedronDetailParameters {
  radius: number;
  detail: number;
}

/** three r180 PolyhedronGeometry: non-indexed, three verts per tri; type param for subclass parameters. */
export class PolyhedronGeometry<
  P extends object = PolyhedronGeometryParameters,
> extends BufferGeometry {
  parameters: P;

  constructor(vertices: number[] = [], indices: number[] = [], radius = 1, detail = 0) {
    super();
    this.type = 'PolyhedronGeometry';
    const params: PolyhedronGeometryParameters = { vertices, indices, radius, detail };
    this.parameters = params as unknown as P;

    const vertexBuffer: number[] = [];
    const uvBuffer: number[] = [];

    const pushVertex = (vertex: Vector3): void => {
      vertexBuffer.push(vertex.x, vertex.y, vertex.z);
    };
    const getVertexByIndex = (index: number, vertex: Vector3): void => {
      const stride = index * 3;
      vertex.x = vertices[stride] as number;
      vertex.y = vertices[stride + 1] as number;
      vertex.z = vertices[stride + 2] as number;
    };
    const subdivideFace = (a: Vector3, b: Vector3, c: Vector3, faceDetail: number): void => {
      const cols = faceDetail + 1;
      const v: Vector3[][] = [];
      for (let i = 0; i <= cols; i++) {
        const row: Vector3[] = [];
        v[i] = row;
        const aj = a.clone().lerp(c, i / cols);
        const bj = b.clone().lerp(c, i / cols);
        const rows = cols - i;
        for (let j = 0; j <= rows; j++) {
          if (j === 0 && i === cols) {
            row[j] = aj;
          } else {
            row[j] = aj.clone().lerp(bj, j / rows);
          }
        }
      }
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < 2 * (cols - i) - 1; j++) {
          const k = Math.floor(j / 2);
          if (j % 2 === 0) {
            pushVertex(v[i]![k + 1]!);
            pushVertex(v[i + 1]![k]!);
            pushVertex(v[i]![k]!);
          } else {
            pushVertex(v[i]![k + 1]!);
            pushVertex(v[i + 1]![k + 1]!);
            pushVertex(v[i + 1]![k]!);
          }
        }
      }
    };
    const subdivide = (faceDetail: number): void => {
      const a = new Vector3();
      const b = new Vector3();
      const c = new Vector3();
      for (let i = 0; i < indices.length; i += 3) {
        getVertexByIndex(indices[i] as number, a);
        getVertexByIndex(indices[i + 1] as number, b);
        getVertexByIndex(indices[i + 2] as number, c);
        subdivideFace(a, b, c, faceDetail);
      }
    };
    const applyRadius = (r: number): void => {
      const vertex = new Vector3();
      for (let i = 0; i < vertexBuffer.length; i += 3) {
        vertex.x = vertexBuffer[i] as number;
        vertex.y = vertexBuffer[i + 1] as number;
        vertex.z = vertexBuffer[i + 2] as number;
        vertex.normalize().multiplyScalar(r);
        vertexBuffer[i] = vertex.x;
        vertexBuffer[i + 1] = vertex.y;
        vertexBuffer[i + 2] = vertex.z;
      }
    };
    const azimuth = (vector: Vector3): number => Math.atan2(vector.z, -vector.x);
    const inclination = (vector: Vector3): number =>
      Math.atan2(-vector.y, Math.sqrt(vector.x * vector.x + vector.z * vector.z));
    const correctUV = (uv: Vector2, stride: number, vector: Vector3, azi: number): void => {
      if (azi < 0 && uv.x === 1) {
        uvBuffer[stride] = uv.x - 1;
      }
      if (vector.x === 0 && vector.z === 0) {
        uvBuffer[stride] = azi / 2 / Math.PI + 0.5;
      }
    };
    // Triangles across seam jump u 1→0; fix by centroid azimuth
    const correctUVs = (): void => {
      const a = new Vector3();
      const b = new Vector3();
      const c = new Vector3();
      const centroid = new Vector3();
      const uvA = new Vector2();
      const uvB = new Vector2();
      const uvC = new Vector2();
      for (let i = 0, j = 0; i < vertexBuffer.length; i += 9, j += 6) {
        a.set(
          vertexBuffer[i] as number,
          vertexBuffer[i + 1] as number,
          vertexBuffer[i + 2] as number,
        );
        b.set(
          vertexBuffer[i + 3] as number,
          vertexBuffer[i + 4] as number,
          vertexBuffer[i + 5] as number,
        );
        c.set(
          vertexBuffer[i + 6] as number,
          vertexBuffer[i + 7] as number,
          vertexBuffer[i + 8] as number,
        );
        uvA.set(uvBuffer[j] as number, uvBuffer[j + 1] as number);
        uvB.set(uvBuffer[j + 2] as number, uvBuffer[j + 3] as number);
        uvC.set(uvBuffer[j + 4] as number, uvBuffer[j + 5] as number);
        centroid.copy(a).add(b).add(c).divideScalar(3);
        const azi = azimuth(centroid);
        correctUV(uvA, j, a, azi);
        correctUV(uvB, j + 2, b, azi);
        correctUV(uvC, j + 4, c, azi);
      }
    };
    const correctSeam = (): void => {
      for (let i = 0; i < uvBuffer.length; i += 6) {
        const x0 = uvBuffer[i] as number;
        const x1 = uvBuffer[i + 2] as number;
        const x2 = uvBuffer[i + 4] as number;
        const max = Math.max(x0, x1, x2);
        const min = Math.min(x0, x1, x2);
        if (max > 0.9 && min < 0.1) {
          if (x0 < 0.2) uvBuffer[i] = (uvBuffer[i] as number) + 1;
          if (x1 < 0.2) uvBuffer[i + 2] = (uvBuffer[i + 2] as number) + 1;
          if (x2 < 0.2) uvBuffer[i + 4] = (uvBuffer[i + 4] as number) + 1;
        }
      }
    };
    const generateUVs = (): void => {
      const vertex = new Vector3();
      for (let i = 0; i < vertexBuffer.length; i += 3) {
        vertex.x = vertexBuffer[i] as number;
        vertex.y = vertexBuffer[i + 1] as number;
        vertex.z = vertexBuffer[i + 2] as number;
        const u = azimuth(vertex) / 2 / Math.PI + 0.5;
        const v = inclination(vertex) / Math.PI + 0.5;
        uvBuffer.push(u, 1 - v);
      }
      correctUVs();
      correctSeam();
    };

    subdivide(detail);
    applyRadius(radius);
    generateUVs();

    this.setAttribute('position', new Float32BufferAttribute(vertexBuffer, 3));
    this.setAttribute('normal', new Float32BufferAttribute(vertexBuffer.slice(), 3));
    this.setAttribute('uv', new Float32BufferAttribute(uvBuffer, 2));
    if (detail === 0) {
      this.computeVertexNormals();
    } else {
      this.normalizeNormals();
    }
  }

  override copy(source: PolyhedronGeometry<P>): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}

/** three r180 TetrahedronGeometry。 */
export class TetrahedronGeometry extends PolyhedronGeometry<PolyhedronDetailParameters> {
  constructor(radius = 1, detail = 0) {
    const vertices = [1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1];
    const indices = [2, 1, 0, 0, 3, 2, 1, 3, 0, 2, 3, 1];
    super(vertices, indices, radius, detail);
    this.type = 'TetrahedronGeometry';
    this.parameters = { radius, detail };
  }
}

/** three r180 OctahedronGeometry。 */
export class OctahedronGeometry extends PolyhedronGeometry<PolyhedronDetailParameters> {
  constructor(radius = 1, detail = 0) {
    const vertices = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
    const indices = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2];
    super(vertices, indices, radius, detail);
    this.type = 'OctahedronGeometry';
    this.parameters = { radius, detail };
  }
}

/** three r180 IcosahedronGeometry。 */
export class IcosahedronGeometry extends PolyhedronGeometry<PolyhedronDetailParameters> {
  constructor(radius = 1, detail = 0) {
    const t = (1 + Math.sqrt(5)) / 2;
    const vertices = [
      -1,
      t,
      0,
      1,
      t,
      0,
      -1,
      -t,
      0,
      1,
      -t,
      0,
      0,
      -1,
      t,
      0,
      1,
      t,
      0,
      -1,
      -t,
      0,
      1,
      -t,
      t,
      0,
      -1,
      t,
      0,
      1,
      -t,
      0,
      -1,
      -t,
      0,
      1,
    ];
    const indices = [
      0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1,
      8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
    ];
    super(vertices, indices, radius, detail);
    this.type = 'IcosahedronGeometry';
    this.parameters = { radius, detail };
  }
}

/** three r180 DodecahedronGeometry。 */
export class DodecahedronGeometry extends PolyhedronGeometry<PolyhedronDetailParameters> {
  constructor(radius = 1, detail = 0) {
    const t = (1 + Math.sqrt(5)) / 2;
    const r = 1 / t;
    const vertices = [
      -1,
      -1,
      -1,
      -1,
      -1,
      1,
      -1,
      1,
      -1,
      -1,
      1,
      1,
      1,
      -1,
      -1,
      1,
      -1,
      1,
      1,
      1,
      -1,
      1,
      1,
      1,
      0,
      -r,
      -t,
      0,
      -r,
      t,
      0,
      r,
      -t,
      0,
      r,
      t,
      -r,
      -t,
      0,
      -r,
      t,
      0,
      r,
      -t,
      0,
      r,
      t,
      0,
      -t,
      0,
      -r,
      t,
      0,
      -r,
      -t,
      0,
      r,
      t,
      0,
      r,
    ];
    const indices = [
      3, 11, 7, 3, 7, 15, 3, 15, 13, 7, 19, 17, 7, 17, 6, 7, 6, 15, 17, 4, 8, 17, 8, 10, 17, 10, 6,
      8, 0, 16, 8, 16, 2, 8, 2, 10, 0, 12, 1, 0, 1, 18, 0, 18, 16, 6, 10, 2, 6, 2, 13, 6, 13, 15, 2,
      16, 18, 2, 18, 3, 2, 3, 13, 18, 1, 9, 18, 9, 11, 18, 11, 3, 4, 14, 12, 4, 12, 0, 4, 0, 8, 11,
      9, 5, 11, 5, 19, 11, 19, 7, 19, 5, 14, 19, 14, 4, 19, 4, 17, 1, 12, 14, 1, 14, 5, 1, 5, 9,
    ];
    super(vertices, indices, radius, detail);
    this.type = 'DodecahedronGeometry';
    this.parameters = { radius, detail };
  }
}

export interface TorusKnotGeometryParameters {
  radius: number;
  tube: number;
  tubularSegments: number;
  radialSegments: number;
  p: number;
  q: number;
}

/** three r180 TorusKnotGeometry。 */
export class TorusKnotGeometry extends BufferGeometry {
  parameters: TorusKnotGeometryParameters;

  constructor(radius = 1, tube = 0.4, tubularSegments = 64, radialSegments = 8, p = 2, q = 3) {
    super();
    this.type = 'TorusKnotGeometry';
    this.parameters = { radius, tube, tubularSegments, radialSegments, p, q };

    tubularSegments = Math.floor(tubularSegments);
    radialSegments = Math.floor(radialSegments);

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const vertex = new Vector3();
    const normal = new Vector3();
    const P1 = new Vector3();
    const P2 = new Vector3();
    const B = new Vector3();
    const T = new Vector3();
    const N = new Vector3();

    const calculatePositionOnCurve = (u: number, position: Vector3): void => {
      const cu = Math.cos(u);
      const su = Math.sin(u);
      const quOverP = (q / p) * u;
      const cs = Math.cos(quOverP);
      position.x = radius * (2 + cs) * 0.5 * cu;
      position.y = radius * (2 + cs) * su * 0.5;
      position.z = radius * Math.sin(quOverP) * 0.5;
    };

    for (let i = 0; i <= tubularSegments; ++i) {
      const u = (i / tubularSegments) * p * Math.PI * 2;
      // Tangent from adjacent curve points, then binormal/normal via cross
      calculatePositionOnCurve(u, P1);
      calculatePositionOnCurve(u + 0.01, P2);
      T.subVectors(P2, P1);
      N.addVectors(P2, P1);
      B.crossVectors(T, N);
      N.crossVectors(B, T);
      B.normalize();
      N.normalize();
      for (let j = 0; j <= radialSegments; ++j) {
        const v = (j / radialSegments) * Math.PI * 2;
        const cx = -tube * Math.cos(v);
        const cy = tube * Math.sin(v);
        vertex.x = P1.x + (cx * N.x + cy * B.x);
        vertex.y = P1.y + (cx * N.y + cy * B.y);
        vertex.z = P1.z + (cx * N.z + cy * B.z);
        vertices.push(vertex.x, vertex.y, vertex.z);
        normal.subVectors(vertex, P1).normalize();
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(i / tubularSegments);
        uvs.push(j / radialSegments);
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
    setBuffers(this, indices, vertices, normals, uvs);
  }

  override copy(source: TorusKnotGeometry): this {
    super.copy(source);
    this.parameters = { ...source.parameters };
    return this;
  }
}
