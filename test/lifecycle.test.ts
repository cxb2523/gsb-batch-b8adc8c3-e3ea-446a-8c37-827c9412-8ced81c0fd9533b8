/**
 * Checks for the life cycle of a garment through `Drape` on the CPU backend: what a cut or a
 * garment swap hands on to the cloth that follows, that a removed cloth leaves nothing behind,
 * and that a cloth started from a state keeps moving with the velocity it had.
 *  1. `cloth.state()` is world-space positions and velocities, continuous with the cloth as it is
 *  2. a cut mesh started from that state carries on without a jump, and comes apart cleanly
 *  3. `replaceCloth` puts the new garment in the old one's place in the wearing order
 *  4. `removeCloth` lets a cloth go of its solver (its memory), and a step under way does not write
 *     to its mesh any more
 *  5. a cloth started with a velocity keeps it (no reset to rest, no drift)
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Drape, cutAlong, type DrapeCloth } from '../src/index';
import { parseWeights } from '../src/weights';

const file = readFileSync(new URL('../public/nedo-weights.bin', import.meta.url));
const weights = parseWeights(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
let failures = 0, lastCheck = performance.now();
function check(name: string, ok: boolean, detail: string) {
  const seconds = ((performance.now() - lastCheck) / 1000).toFixed(1);
  lastCheck = performance.now();
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${seconds} s): ${detail}`);
  if (!ok) failures++;
}

/** A cloth in free fall, so it is in motion the whole time and a state handover has something to carry. */
async function falling(gy = -9.81) {
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 2, gravity: [0, gy, 0] } });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2, 4, 4)); // at the origin: local and world space agree
  const cloth = await drape.addCloth(mesh);
  return { drape, mesh, cloth };
}

// 1. `state()` gives the cloth's world positions and velocities from one instant: the velocity is
//    the motion the last substep made, so a cloth handed this state goes on exactly as it moved.
{
  const { drape, mesh, cloth } = await falling();
  for (let s = 0; s < 20; s++) await drape.step();
  const before = await cloth.state();
  await drape.step();
  const after = await cloth.state();
  const geometry = mesh.geometry.getAttribute('position');
  let positionError = 0;
  for (let i = 0; i < geometry.count; i++) {
    positionError = Math.max(positionError, Math.abs(after.positions[3 * i] - geometry.getX(i)),
      Math.abs(after.positions[3 * i + 1] - geometry.getY(i)), Math.abs(after.positions[3 * i + 2] - geometry.getZ(i)));
  }
  // The velocity read with the positions of substep N is (pos_N - pos_{N-1}) / dt, by definition.
  const dt = drape.params.dt;
  let velocityError = 0, speed = 0;
  for (let i = 0; i < after.positions.length; i++) {
    velocityError = Math.max(velocityError, Math.abs(after.velocities[i] - (after.positions[i] - before.positions[i]) / dt));
    speed = Math.max(speed, Math.abs(after.velocities[i]));
  }
  check('state() gives positions and the velocity that matches the last substep', positionError < 1e-6 && velocityError < 1e-3 && speed > 0.1,
    `positions off the mesh by ${positionError.toExponential(1)} m, velocity off the actual substep motion by ` +
    `${velocityError.toExponential(1)} m/s, fastest ${speed.toFixed(2)} m/s`);
}

// 2. A cut mesh started from the state goes on from it: no jump, and the pieces move with the cloth.
{
  const { drape, mesh, cloth } = await falling();
  for (let s = 0; s < 20; s++) await drape.step();
  const state = await cloth.state();
  const rest = Float32Array.from(mesh.geometry.getAttribute('position').array);
  const count = rest.length / 3;
  const faces = Uint32Array.from(mesh.geometry.getIndex()!.array);
  const cut = cutAlong(count, faces, [2, 7, 12, 17, 22]); // border to border, down the middle of a 5 x 5 grid
  const positions = new Float32Array(3 * cut.source.length), velocities = new Float32Array(3 * cut.source.length);
  for (let v = 0; v < cut.source.length; v++) {
    positions.set(state.positions.subarray(3 * cut.source[v], 3 * cut.source[v] + 3), 3 * v);
    velocities.set(state.velocities.subarray(3 * cut.source[v], 3 * cut.source[v] + 3), 3 * v);
  }
  // Copies are moved a fifth of a millimetre off their originals, as the demo does, so they are not welded.
  for (let v = count; v < cut.source.length; v++) positions[3 * v] += 2e-4;
  const cutGeometry = new THREE.BufferGeometry();
  cutGeometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(rest), 3));
  cutGeometry.setIndex(new THREE.BufferAttribute(cut.faces, 1));
  const cutMesh = new THREE.Mesh(cutGeometry);
  const made = await drape.addCloth(cutMesh, { start: { positions, velocities } });
  drape.replaceCloth(cloth, made);
  const before = positions.slice();
  await drape.step();
  const after = cutMesh.geometry.getAttribute('position').array as Float32Array;
  let jump = 0;
  for (let i = 0; i < after.length; i += 3) jump = Math.max(jump, Math.hypot(after[i] - before[i], after[i + 1] - before[i + 1], after[i + 2] - before[i + 2]));
  // One substep of the fall moves 2.2 mm; a jump would be centimetres. (The cut pieces also settle
  // over a substep, so allow a few such steps.)
  const step = 0.654 / 300 + 0.5 * 9.81 / 300 ** 2;
  check('a cut started from the state does not jump', jump > 0 && jump < 8 * step,
    `the furthest vertex moved ${(jump * 1000).toFixed(2)} mm in the first substep after the cut ` +
    `(one substep of the fall is ${(step * 1000).toFixed(2)} mm)`);
}

// 3. `replaceCloth` puts the new cloth in the old one's place in the wearing order.
{
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 1 } });
  const inner = await drape.addCloth(new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1, 1, 1)));
  const outer = await drape.addCloth(new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1, 1, 1)));
  const replaced = await drape.addCloth(new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1, 2, 2)));
  // Replace the inner one; the new one must sit before the outer one, exactly where it was.
  drape.replaceCloth(inner, replaced);
  const order = drape.cloths;
  const placed = order[0] === replaced && order[1] === outer && order.length === 2 && inner.disposed && !order.includes(inner);
  check('a replaced cloth takes the old one\'s place', placed,
    `wearing order after swapping the inner garment: ${order.length} cloths, new inner first: ${order[0] === replaced}`);
}

// 4. A removed cloth lets go of its solver, and a step under way does not write to its mesh.
{
  const { drape, mesh, cloth } = await falling();
  const bodyBefore = mesh.geometry.getAttribute('position').array.slice() as Float32Array;
  const memoryBefore = drape.memoryBytes; // the CPU solver's arrays are JavaScript memory: 0
  const pending = drape.step(); // a step is under way when the cloth is removed
  drape.removeCloth(cloth);
  await pending;
  drape.step(); // ... and another one, to let a deferred disposal happen (see removeCloth)
  await drape.step();
  const removed = cloth.disposed && !drape.cloths.includes(cloth);
  const untouched = mesh.geometry.getAttribute('position').array.every((value, i) => value === bodyBefore[i]);
  const memoryAfter = drape.memoryBytes;
  check('a removed cloth is let go of and left unwritten', removed && untouched && memoryAfter === 0 && memoryBefore === 0,
    `removed: ${removed}, mesh untouched by the step under way: ${untouched}, solver memory ${memoryBefore} -> ${memoryAfter} bytes`);
}

// 5. A cloth started with a velocity keeps it moving at it, and does not drift when stepped repeatedly.
{
  const drape = await Drape.create({ weights, backend: 'cpu', params: { iterations: 1, gravity: [0, 0, 0] } });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2, 2, 2));
  const count = mesh.geometry.getAttribute('position').count;
  mesh.updateWorldMatrix(true, false);
  const positions = new Float32Array(3 * count), velocities = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) {
    positions.set([mesh.geometry.getAttribute('position').getX(i), mesh.geometry.getAttribute('position').getY(i), 0], 3 * i);
    velocities.set([0.3, 0, 0], 3 * i);
  }
  const cloth = await drape.addCloth(mesh, { start: { positions, velocities } });
  const start = (await cloth.state()).positions[0];
  for (let s = 0; s < 30; s++) await drape.step();
  const end = (await cloth.state()).positions[0];
  // 30 substeps at 1/300 s and 0.3 m/s is 30 mm. (The flat sheet is rigid in its own plane, so it
  // moves as a whole; this checks the velocity was taken as given, not that the physics runs.)
  const travelled = end - start;
  let finite = true;
  const state = await cloth.state();
  for (const value of state.positions) finite &&= Number.isFinite(value);
  check('a cloth started with a velocity keeps it', finite && Math.abs(travelled - 0.03) < 0.006,
    `travelled ${(travelled * 1000).toFixed(1)} mm in 0.1 s at 0.3 m/s, positions finite: ${finite}`);
}

process.exit(failures ? 1 : 0);
