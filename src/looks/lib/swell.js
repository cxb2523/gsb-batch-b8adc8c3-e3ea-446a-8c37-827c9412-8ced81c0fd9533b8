// The swell of a calm liquid: how far its surface leans from level at a point, read from a
// small map of slopes that tiles. The map is a patch of random waves of many lengths running
// every way, so it has none of the weave a few sine waves make where they cross; two copies
// of it, of different sizes and turned apart, drift over each other so the tiling never
// shows. Far off, where a pixel covers many waves, the map's smaller copies of itself
// (its mipmaps) average them away, and the surface is level instead of flickering.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';
import { randomFrom } from './random.js';

// The map is this many texels each way, made of this many waves, each fitting between
// these numbers of times across it.
const SIZE = 128;
const WAVES = 32;
const FEWEST = 2;
const MOST = 8;
// A wave's height falls with its number across the map, to this power: long waves are tall.
const FALL = 1.6;
// The steepest slope the map holds, in times the slopes' usual size.
const STEEPEST = 3;
// The two copies: how many world units a tile of each covers, how far it is turned, in
// radians, how fast it drifts, in tiles a second each way, and how strong it is.
const COPIES = [
  { tile: 21, turn: 0, drift: [0.006, 0.004], strength: 1 },
  { tile: 57, turn: 0.6, drift: [-0.003, 0.002], strength: 1.2 },
];

// The map: the surface's slope along x in red and along z in green, level at a half.
let map = null;
function slopes() {
  if (map) return map;
  const random = randomFrom(7);
  const waves = [];
  while (waves.length < WAVES) {
    const way = random() * Math.PI * 2;
    const times = FEWEST + random() * (MOST - FEWEST);
    const x = Math.round(Math.cos(way) * times);
    const z = Math.round(Math.sin(way) * times);
    if (x || z) waves.push({ x, z, phase: random() * Math.PI * 2, height: Math.hypot(x, z) ** -FALL });
  }
  const leans = new Float32Array(SIZE * SIZE * 2);
  let sum = 0;
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      let alongX = 0;
      let alongZ = 0;
      for (const wave of waves) {
        const steep = wave.height * Math.sin(((wave.x * column + wave.z * row) / SIZE) * Math.PI * 2 + wave.phase);
        alongX += steep * wave.x;
        alongZ += steep * wave.z;
      }
      const i = (row * SIZE + column) * 2;
      leans[i] = alongX;
      leans[i + 1] = alongZ;
      sum += alongX * alongX + alongZ * alongZ;
    }
  }
  const usual = Math.sqrt(sum / leans.length);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    for (let part = 0; part < 2; part++) {
      const lean = Math.min(Math.max(leans[i * 2 + part] / (usual * STEEPEST), -1), 1);
      data[i * 4 + part] = Math.round((lean * 0.5 + 0.5) * 255);
    }
    data[i * 4 + 3] = 255;
  }
  map = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  map.wrapS = RepeatWrapping;
  map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// How far the surface leans at the level point `at` (a vec2 of world x and z) at `time`
// seconds: a vec2 along x and z, of about 1 in size where the swell is at its usual. For
// the fragment stage.
export function swellAt(at, time) {
  let lean = vec2(0);
  for (const { tile, turn, drift, strength } of COPIES) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const turned = vec2(at.x.mul(c).add(at.y.mul(s)), at.y.mul(c).sub(at.x.mul(s)));
    const read = texture(slopes(), turned.div(tile).add(vec2(...drift).mul(time))).xy.sub(0.5).mul(2 * STEEPEST);
    // The slope the copy holds, turned back to the world's x and z.
    lean = lean.add(vec2(read.x.mul(c).sub(read.y.mul(s)), read.y.mul(c).add(read.x.mul(s))).mul(strength));
  }
  return lean;
}
