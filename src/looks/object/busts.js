// Busts on plinths, in polished granite, standing in two loose rows to either side of the
// ridge as in a sculpture gallery, each turned a little towards it. The bust is the head
// of Michelangelo's David, from the scan of a plaster cast of it that SMK, the National
// Gallery of Denmark, has placed in the public domain (KAS2232), cut down to a small
// model (david.bin). The plinths stand at once and the heads join them when the model has
// arrived. They have no weight and touch nothing.
import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cameraPosition, clamp, dFdx, dFdy, dot, length, max, mix, mx_noise_float, normalWorld, normalize, positionGeometry, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { copies, shiny } from '../lib/object-kit.js';

// A bust on its plinth 1 tall: how high the plinth stands, how wide its shaft is, and its
// foot and its cap, each how wide and how thick.
const PLINTH = 0.5;
const SHAFT = 0.22;
const FOOT = [0.3, 0.035];
const CAP = [0.29, 0.03];
// The granite: a grey ground with paler and pinker crystals in it and flecks of black.
// Each of its grains: how many lie along the bust's height, where in the grain's own
// noise it begins and is whole, and how much of it shows.
const GROUND = [0.6, 0.58, 0.58];
const QUARTZ = { colour: [0.86, 0.85, 0.83], fine: 120, from: 0.05, by: 0.3, shows: 0.4 };
const FELDSPAR = { colour: [0.8, 0.56, 0.55], fine: 60, from: 0, by: 0.45, shows: 0.4 };
const MICA = { colour: [0.05, 0.05, 0.06], fine: 190, from: 0.34, by: 0.5, shows: 0.45 };
// A grain smaller than a pixel is left out, fading between these shares of a pixel.
const GRAIN_LOST = [0.35, 0.9];
// How far the pink crystals take the palette's middle colour, and how dark the plinth's
// granite is beside the bust's.
const TINTED = 0.45;
const PLINTH_DARK = 0.6;
// The stone is darker where it turns away from the eye, down to this share of its colour,
// as carving is under a light held beside the eye: it picks the features out, which the
// scene's one high light leaves flat.
const TURNED = 0.42;
// Each bust: where it stands, its height with its plinth in world units, and how far it
// is turned.
const PLACES = [
  { at: [-30, 0, -46], size: 16, turn: 0.5 },
  { at: [21, 0, -80], size: 17, turn: -0.45 },
  { at: [-38, 0, -92], size: 19, turn: 0.4 },
  { at: [30, 0, -126], size: 20, turn: -0.35 },
  { at: [-49, 0, -150], size: 22, turn: 0.3 },
  { at: [41, 0, -178], size: 24, turn: -0.25 },
];

// How quickly a bust grows into the scene and shrinks out of it, as a share of the way a
// second.
const GROWS = 2.5;

// The plinth: a square shaft on a wider foot, under a wider cap, standing on the origin.
function plinth() {
  const slab = ([wide, thick], y) => new BoxGeometry(wide, thick, wide).translate(0, y + thick / 2, 0);
  const parts = [
    slab(FOOT, 0),
    slab([SHAFT, PLINTH - FOOT[1] - CAP[1]], FOOT[1]),
    slab(CAP, PLINTH - CAP[1]),
  ];
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

// The head's model: its points and triangles, read once from david.bin and kept. The file
// holds how many points and triangles there are, the least corner of the box the points
// lie in and the box's size, each point as three whole numbers from 0 to 65535 across
// that box, and each triangle as three points' numbers. The head stands on the origin, 1
// tall, looking along z.
const MODEL = new URL('./david.bin', import.meta.url);
let model = null;
let arriving = null;
function arrive() {
  arriving ??= fetch(MODEL)
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${response.status}`))))
    .then((file) => {
      const [points, triangles] = new Uint32Array(file, 0, 2);
      const box = new Float32Array(file, 8, 6);
      const packed = new Uint16Array(file, 32, points * 3);
      const position = new Float32Array(points * 3);
      for (let i = 0; i < position.length; i++) position[i] = box[i % 3] + (packed[i] / 65535) * box[3 + (i % 3)];
      model = { position, index: new Uint16Array(file, 32 + points * 6, triangles * 3) };
      return model;
    })
    .catch(() => {
      // Asked for again by whatever is built next.
      arriving = null;
      return null;
    });
  return arriving;
}

// The head, standing on the plinth.
function head({ position, index }) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position.slice(), 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.scale(1 - PLINTH, 1 - PLINTH, 1 - PLINTH).translate(0, PLINTH, 0);
  geometry.computeVertexNormals();
  return geometry;
}

export default {
  name: 'busts',
  most: PLACES.length,
  weightless: true,
  chance: 0.4,
  build: (o) => {
    // The granite, read from a point's place in the bust itself, so that each carries its
    // own grain wherever it stands.
    const at = positionGeometry;
    const pixel = max(length(dFdx(at)), length(dFdy(at)));
    const grain = ({ fine, from, by, shows }, seed) => smoothstep(from, by, mx_noise_float(at.mul(fine).add(seed)))
      .mul(shows).mul(smoothstep(GRAIN_LOST[1], GRAIN_LOST[0], pixel.mul(fine)));
    let stone = vec3(...GROUND);
    stone = mix(stone, mix(vec3(...FELDSPAR.colour), o.stops[1], TINTED), grain(FELDSPAR, 3.1));
    stone = mix(stone, vec3(...QUARTZ.colour), grain(QUARTZ, 11.7));
    stone = mix(stone, vec3(...MICA.colour), grain(MICA, 23.3));
    const towards = clamp(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))), 0, 1);
    const colour = stone.mul(mix(PLINTH_DARK, 1, smoothstep(PLINTH - 0.004, PLINTH + 0.004, at.y))).mul(mix(TURNED, 1, towards));
    const shine = shiny(o, { colour, gloss: 0, afar: true });

    const object = new Group();
    const plinths = copies(o, plinth(), shine, PLACES.length);
    object.add(plinths.mesh);
    // The heads, once their model is here: at once if it has been read before.
    let heads = null;
    let gone = false;
    const crown = (read) => {
      if (gone || heads || !read) return;
      heads = copies(o, head(read), shine, PLACES.length);
      object.add(heads.mesh);
    };
    if (model) crown(model);
    else arrive().then(crown);

    const upright = new Vector3(0, 1, 0);
    const still = PLACES.map(({ at: [x, y, z], turn }) => ({ at: { x, y, z }, turn: new Quaternion().setFromAxisAngle(upright, turn) }));
    const shown = PLACES.map(() => 0);
    let count = 0;
    return {
      object,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), PLACES.length);
      },
      leaving: () => shown.some((share) => share > 0),
      frame({ dt }) {
        let last = 0;
        PLACES.forEach((place, i) => {
          const want = i < count ? 1 : 0;
          shown[i] += (want - shown[i]) * Math.min(Math.max(dt, 0) * GROWS, 1);
          if (Math.abs(want - shown[i]) < 1e-3) shown[i] = want;
          if (shown[i] <= 0) return;
          last = i + 1;
          // Eased, so it settles into its size.
          const size = place.size * shown[i] * shown[i] * (3 - 2 * shown[i]);
          plinths.put(i, still[i].at, still[i].turn, size);
          heads?.put(i, still[i].at, still[i].turn, size);
        });
        plinths.show(last);
        heads?.show(last);
      },
      dispose() {
        gone = true;
        plinths.dispose();
        heads?.dispose();
      },
    };
  },
};
