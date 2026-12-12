/**
 * End-to-end life-cycle stress on the CPU backend, mirroring what the character demo does through
 * `cutDress` and the shirt toggle:
 *  A. one cloth is cut again and again, each cut handed the previous cloth's exact state and the
 *     new cloth replacing the old in `Drape.cloths`; a sphere collider moves while this happens.
 *     Every handoff must be jump-free, every old cloth must be marked disposed, the cloth count
 *     must not grow, and after many rounds the positions must still be finite and bounded and the
 *     cloth must not explode or sink through the colliders.
 *  B. a second garment (the T-shirt) is added and removed in repeated rounds: the cloth count and
 *     the disposed flags must return to the right state every time, and a double remove is safe.
 *  C. cutting the inner (dress) cloth while an outer (shirt) cloth is worn keeps the wearing order
 *     `[new dress, shirt]` and leaves the shirt simulating untouched.
 *  D. a cut that crosses an edge the stroke split first (`splitEdges`) carries the interpolated
 *     state of the new vertex without a jump.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Drape, cutAlong, splitEdges, type DrapeCloth } from '../src/index';
import { parseWeights } from '../src/weights';

// The 48-wide demo network is enough for a life-cycle test; the solver accuracy is covered elsewhere.
const file = readFileSync(new URL('../public/nedo-48.bin', import.meta.url));
const weights = parseWeights(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
let failures = 0, lastCheck = performance.now();
function check(name: string, ok: boolean, detail: string) {
  const seconds = ((performance.now() - lastCheck) / 1000).toFixed(1);
  lastCheck = performance.now();
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${seconds} s): ${detail}`);
  if (!ok) failures++;
}

/** A regular indexed grid in the XZ plane at height `y`, row `i` along x and `j` along z. */
function sheetGeometry(nx: number, nz: number, side: number, y: number) {
  const positions = new Float32Array(nx * nz * 3);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    positions.set([(i / (nx - 1) - 0.5) * side, y, (j / (nz - 1) - 0.5) * side], 3 * (i * nz + j));
  }
  const index: number[] = [];
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < nz - 1; j++) {
    const a = i * nz + j, b = a + nz;
    index.push(a, b + 1, b, a, a + 1, b + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return { geometry, rest: Float32Array.from(positions), faces: Uint32Array.from(index) };
}

/** Edge graph of an indexed mesh: neighbours per vertex and which edges are on the border. */
function edgeGraph(faces: ArrayLike<number>, count: number) {
  const next: number[][] = Array.from({ length: count }, () => []);
  const uses = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * count + b : b * count + a);
  for (let t = 0; t < faces.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = faces[t + k], b = faces[t + ((k + 1) % 3)];
      if (next[a][next[a].length - 1] !== b && !next[a].includes(b)) next[a].push(b);
      if (!next[b].includes(a)) next[b].push(a);
      uses.set(key(a, b), (uses.get(key(a, b)) ?? 0) + 1);
    }
  }
  const border = new Uint8Array(count);
  for (const [k, n] of uses) if (n === 1) { border[Math.floor(k / count)] = 1; border[k % count] = 1; }
  return { next, border };
}

/**
 * A walk along mesh edges from a border vertex, greedily following `direction` in the XZ plane
 * (positions given), until another border vertex is reached. The path is always a valid edge path
 * for `cutAlong`.
 */
function walkCutPath(rest: Float32Array, faces: Uint32Array, angle: number, maxHops = 40): number[] {
  const count = rest.length / 3;
  const { next, border } = edgeGraph(faces, count);
  const dx = Math.sin(angle), dz = Math.cos(angle);
  let start = -1, best = Infinity;
  for (let v = 0; v < count; v++) {
    if (!border[v]) continue;
    // A border vertex on the side the cut starts from: maximise projection against -direction.
    const score = -(rest[3 * v] * dx + rest[3 * v + 2] * dz);
    if (score < best) { best = score; start = v; }
  }
  if (start < 0) return [];
  const path = [start];
  let prev = -1, cur = start;
  for (let hop = 0; hop < maxHops; hop++) {
    if (hop > 0 && border[cur]) break;
    let pick = -1, pickScore = -Infinity;
    for (const w of next[cur]) {
      if (w === prev || path.includes(w)) continue;
      const vx = rest[3 * w] - rest[3 * cur], vz = rest[3 * w + 2] - rest[3 * cur + 2];
      const len = Math.hypot(vx, vz) || 1;
      const score = (vx * dx + vz * dz) / len + 0.02 * Math.random();
      if (score > pickScore) { pickScore = score; pick = w; }
    }
    if (pick < 0) break;
    path.push(pick);
    prev = cur; cur = pick;
  }
  return path.length >= 2 ? path : [];
}

/**
 * The demo's cut handoff (`cutDress` without pin release): read the cloth's one-instant state,
 * map it onto the cut vertices (splits interpolate from their edge ends), separate the duplicated
 * seam copies by 0.2 mm, add the cut mesh as a new cloth with that state and replace the old one
 * in place. Returns the new cloth, its rest/faces for the next round and the first-step jump.
 */
async function handoffCut(
  drape: Drape, cloth: DrapeCloth, rest: Float32Array, faces: Uint32Array,
  path: number[], splits: number[][] = [],
) {
  const state = await cloth.state();
  const given = rest.length / 3;
  const count = given + splits.length;
  const split = splits.length ? splitEdges(given, faces, splits.flatMap(([a, b]) => [a, b])) : faces;
  const cut = cutAlong(count, split, path);
  const total = cut.source.length;
  if (state.positions.length !== 3 * cloth.mesh.geometry.getAttribute('position').count) {
    throw new Error('cycle test: state length does not match the cloth mesh');
  }
  const nextRest = new Float32Array(3 * total), positions = new Float32Array(3 * total), velocities = new Float32Array(3 * total);
  const at = (values: ArrayLike<number>, v: number, c: number) => {
    if (v < given) return values[3 * v + c];
    const [from, to, t] = splits[v - given];
    return values[3 * from + c] + t * (values[3 * to + c] - values[3 * from + c]);
  };
  for (let v = 0; v < total; v++) {
    const from = cut.source[v];
    for (let c = 0; c < 3; c++) {
      nextRest[3 * v + c] = at(rest, from, c);
      positions[3 * v + c] = at(state.positions, from, c);
      velocities[3 * v + c] = at(state.velocities, from, c);
    }
  }
  // Move each cut copy a fifth of a millimetre toward its own triangles so it is not welded back.
  for (const shape of [nextRest, positions]) {
    const centre = new Float32Array(3 * total), uses = new Uint32Array(total);
    for (let t = 0; t < cut.faces.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const v = cut.faces[t + k];
        if (v < count) continue;
        uses[v] += 3;
        for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) centre[3 * v + c] += shape[3 * cut.faces[t + j] + c];
      }
    }
    for (let v = count; v < total; v++) {
      const d = [0, 1, 2].map((c) => centre[3 * v + c] / Math.max(uses[v], 1) - shape[3 * v + c]);
      const length = Math.hypot(...d) || 1;
      for (let c = 0; c < 3; c++) shape[3 * v + c] += (2e-4 * d[c]) / length;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(nextRest), 3));
  geometry.setIndex(new THREE.BufferAttribute(cut.faces, 1));
  const mesh = new THREE.Mesh(geometry);
  const made = await drape.addCloth(mesh, { start: { positions, velocities }, material: { density: 0.3, stretchStiffness: 6, areaStiffness: 12, bendStiffness: 1.5e-3, friction: 0.3 } });
  const start = positions.slice();
  drape.replaceCloth(cloth, made);
  cloth.mesh.geometry.dispose();
  // One substep on the new cloth and measure the jump from the handed state.
  await drape.step();
  const after = mesh.geometry.getAttribute('position').array as Float32Array;
  let jump = 0;
  for (let i = 0; i < after.length; i += 3) {
    jump = Math.max(jump, Math.hypot(after[i] - start[i], after[i + 1] - start[i + 1], after[i + 2] - start[i + 2]));
  }
  return { cloth: made, mesh, rest: nextRest, faces: cut.faces, jump, total };
}

function clothBounds(p: Float32Array) {
  let finite = true, minY = Infinity, maxY = -Infinity, maxR = 0, maxEdge = 0;
  for (let i = 0; i < p.length; i += 3) {
    finite &&= Number.isFinite(p[i]) && Number.isFinite(p[i + 1]) && Number.isFinite(p[i + 2]);
    minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]);
    maxR = Math.max(maxR, Math.hypot(p[i], p[i + 2]));
  }
  return { finite, minY, maxY, maxR };
}

// A. Repeated cuts with a moving sphere.
{
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 3, damping: 0.9, velocitySmoothing: 0.045 } });
  drape.addPlane(new THREE.Vector3(0, 1, 0), 0);
  const sphere = drape.addSphere(new THREE.Vector3(0, 0.28, 0), 0.2);
  const sheet = sheetGeometry(9, 9, 0.5, 0.56);
  const mesh = new THREE.Mesh(sheet.geometry);
  let cloth = await drape.addCloth(mesh, { material: { density: 0.3, stretchStiffness: 6, areaStiffness: 12, bendStiffness: 1.5e-3, friction: 0.3 } });
  let rest: Float32Array = sheet.rest;
  let faces: Uint32Array = sheet.faces;
  const removed: DrapeCloth[] = [];
  for (let s = 0; s < 90; s++) { sphere.center.x = Math.sin(s / 18) * 0.05; await drape.step(); }
  let maxJump = 0, maxEdge = 0, worstMinY = Infinity, worstSphereGap = Infinity;
  const rounds = 6;
  for (let round = 0; round < rounds; round++) {
    const path = walkCutPath(rest, faces, (round * 0.7) % (Math.PI * 2));
    if (path.length < 2) { check(`cycle A round ${round}: a cut path was found`, false, 'walker returned nothing'); break; }
    const old = cloth;
    const handoff = await handoffCut(drape, cloth, rest, faces, path);
    removed.push(old);
    cloth = handoff.cloth; rest = handoff.rest; faces = handoff.faces;
    maxJump = Math.max(maxJump, handoff.jump);
    if (drape.cloths.length !== 1 || old.disposed !== true || drape.cloths[0] !== cloth) {
      check(`cycle A round ${round}: exactly one live cloth, old disposed`, false,
        `cloths=${drape.cloths.length}, old.disposed=${old.disposed}, current first=${drape.cloths[0] === cloth}`);
      break;
    }
    for (let s = 0; s < 22; s++) { sphere.center.x += 0.0012; await drape.step(); }
    const p = cloth.mesh.geometry.getAttribute('position').array as Float32Array;
    const b = clothBounds(p);
    worstMinY = Math.min(worstMinY, b.minY);
    for (let t = 0; t < faces.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = 3 * faces[t + k], c = 3 * faces[t + ((k + 1) % 3)];
      maxEdge = Math.max(maxEdge, Math.hypot(p[a] - p[c], p[a + 1] - p[c + 1], p[a + 2] - p[c + 2]));
    }
    let gap = Infinity;
    for (let v = 0; v < p.length; v += 3) gap = Math.min(gap, Math.hypot(p[v] - sphere.center.x, p[v + 1] - 0.28, p[v + 2]) - 0.2);
    worstSphereGap = Math.min(worstSphereGap, gap);
    if (!b.finite || b.minY < -0.03 || b.maxY > 1.4 || b.maxR > 1.6 || maxEdge > 0.6 || gap < -0.03) {
      check(`cycle A round ${round}: cloth stays bounded and finite`, false,
        `finite=${b.finite}, y=[${b.minY.toFixed(3)},${b.maxY.toFixed(3)}], maxR=${b.maxR.toFixed(2)}, maxEdge=${maxEdge.toFixed(3)}, sphereGap=${gap.toFixed(3)}`);
      break;
    }
  }
  const allRemoved = removed.every((c) => c.disposed);
  const finalP = cloth.mesh.geometry.getAttribute('position').array as Float32Array;
  const finalBounds = clothBounds(finalP);
  check('A. six repeated cuts hand on state and release the old cloth',
    maxJump > 0 && maxJump < 0.02 && drape.cloths.length === 1 && allRemoved && finalBounds.finite,
    `worst first-substep jump ${(maxJump * 1000).toFixed(2)} mm (limit 20 mm), ${removed.length} old cloths all disposed, ` +
    `${drape.cloths.length} live, final y=[${finalBounds.minY.toFixed(3)},${finalBounds.maxY.toFixed(3)}], max edge ${(maxEdge * 100).toFixed(1)} cm, ` +
    `worst sphere clearance ${(worstSphereGap * 1000).toFixed(1)} mm, lowest y ${(worstMinY * 1000).toFixed(1)} mm`);
  drape.dispose();
}

// B. Repeated shirt add/remove cycles.
{
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 3 } });
  drape.addPlane(new THREE.Vector3(0, 1, 0), 0);
  const dressGeo = sheetGeometry(7, 7, 0.4, 0.9);
  const dress = await drape.addCloth(new THREE.Mesh(dressGeo.geometry));
  let leaked = 0;
  for (let round = 0; round < 6; round++) {
    const shirtGeo = sheetGeometry(5, 5, 0.22, 0.95);
    const shirt = await drape.addCloth(new THREE.Mesh(shirtGeo.geometry), { contactRadius: 0.004 });
    const addedCount = drape.cloths.length;
    if (addedCount !== 2 || drape.cloths[1] !== shirt) { check(`B round ${round}: shirt is second`, false, `cloths=${addedCount}`); break; }
    for (let s = 0; s < 8; s++) await drape.step();
    drape.removeCloth(shirt);
    drape.removeCloth(shirt); // a second remove must be a safe no-op
    shirtGeo.geometry.dispose();
    const removedCount = drape.cloths.length;
    if (!shirt.disposed || removedCount !== 1 || drape.cloths[0] !== dress) {
      check(`B round ${round}: shirt removed cleanly`, false, `disposed=${shirt.disposed}, cloths=${removedCount}`);
      leaked++;
      break;
    }
  }
  // A final shirt stays and simulates with the dress.
  const finalShirtGeo = sheetGeometry(5, 5, 0.22, 0.95);
  const shirt = await drape.addCloth(new THREE.Mesh(finalShirtGeo.geometry));
  for (let s = 0; s < 40; s++) await drape.step();
  const sp = shirt.mesh.geometry.getAttribute('position').array as Float32Array;
  const sb = clothBounds(sp);
  check('B. shirt add/remove cycles leave one dress and a finite final shirt',
    leaked === 0 && drape.cloths.length === 2 && drape.cloths[0] === dress && drape.cloths[1] === shirt && sb.finite && sb.minY > -0.02,
    `cycles clean, cloths=${drape.cloths.length}, shirt y=[${sb.minY.toFixed(3)},${sb.maxY.toFixed(3)}], finite=${sb.finite}, memoryBytes=${drape.memoryBytes}`);
  drape.dispose();
}

// C. Cutting the inner dress while the outer shirt is worn preserves order and the shirt keeps going.
{
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 3, velocitySmoothing: 0.045 } });
  drape.addPlane(new THREE.Vector3(0, 1, 0), 0);
  const dressSheet = sheetGeometry(9, 9, 0.5, 0.6);
  let dress = await drape.addCloth(new THREE.Mesh(dressSheet.geometry));
  let rest: Float32Array = dressSheet.rest;
  let faces: Uint32Array = dressSheet.faces;
  const shirtSheet = sheetGeometry(5, 5, 0.24, 0.92);
  const shirt = await drape.addCloth(new THREE.Mesh(shirtSheet.geometry), { contactRadius: 0.004 });
  for (let s = 0; s < 60; s++) await drape.step();
  const shirtBefore = (await shirt.state()).positions.slice();
  let orderOk = true;
  for (let round = 0; round < 3; round++) {
    const path = walkCutPath(rest, faces, round * 1.1 + 0.4);
    if (path.length < 2) { orderOk = false; break; }
    const handoff = await handoffCut(drape, dress, rest, faces, path);
    dress = handoff.cloth; rest = handoff.rest; faces = handoff.faces;
    for (let s = 0; s < 12; s++) await drape.step();
    if (drape.cloths.length !== 2 || drape.cloths[0] !== dress || drape.cloths[1] !== shirt) { orderOk = false; break; }
  }
  const shirtAfter = (await shirt.state()).positions;
  let shirtMoved = 0, shirtFinite = true;
  for (let i = 0; i < shirtAfter.length; i += 3) {
    shirtFinite &&= Number.isFinite(shirtAfter[i]) && Number.isFinite(shirtAfter[i + 1]) && Number.isFinite(shirtAfter[i + 2]);
    shirtMoved = Math.max(shirtMoved, Math.hypot(shirtAfter[i] - shirtBefore[i], shirtAfter[i + 1] - shirtBefore[i + 1], shirtAfter[i + 2] - shirtBefore[i + 2]));
  }
  check('C. dress cuts with a shirt worn keep [dress, shirt] order and the shirt simulates',
    orderOk && shirtFinite && shirtMoved > 0,
    `order preserved over 3 dress cuts: ${orderOk}; shirt stayed the same cloth, moved ${(shirtMoved * 1000).toFixed(1)} mm, finite=${shirtFinite}; ` +
    `cloths=${drape.cloths.map((c) => c === dress ? 'dress' : c === shirt ? 'shirt' : '?').join('>')}`);
  drape.dispose();
}

// D. A cut through a split edge: the new vertex's state is interpolated and the handoff does not jump.
{
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 3 } });
  const sheet = sheetGeometry(7, 7, 0.4, 0.5);
  const cloth = await drape.addCloth(new THREE.Mesh(sheet.geometry));
  for (let s = 0; s < 30; s++) await drape.step();
  // Split the interior edge between grid vertices (i=3,j=3)=24 and (i=3,j=4)=25 at its middle.
  const a = 3 * 7 + 3, b = 3 * 7 + 4;
  const path = [a, 49, b]; // 49 is the split vertex (given = 49)
  const handoff = await handoffCut(drape, cloth, sheet.rest, sheet.faces, path, [[a, b, 0.5]]);
  const p = handoff.mesh.geometry.getAttribute('position').array as Float32Array;
  const bnd = clothBounds(p);
  check('D. cut through a split edge carries interpolated state without a jump',
    handoff.jump < 0.02 && bnd.finite && handoff.total === sheet.rest.length / 3 + 1 + 1,
    `jump ${(handoff.jump * 1000).toFixed(2)} mm, cut vertices ${handoff.total} (49 original + 1 split + 1 copy expected), finite=${bnd.finite}`);
  drape.dispose();
}

process.exit(failures ? 1 : 0);
