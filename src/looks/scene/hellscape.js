// A hellscape: the ridge's sheet is a river of lava, crusted over in dark plates that glow
// through every crack, which the music raises into burning waves. The river runs on from
// it between black cliffs and winds back to the foot of a volcano, which pours lava down
// its flanks, throws up glowing rocks on the beat and sends a column of smoke up into the
// sky. Round it the land is crags of black rock, split here and there by glowing fissures.
// The ground is solid, so what is dropped on it bounces and rolls down into the hollows,
// and is thrown out again as they rise.
//
// What a scene takes is listed by slot, as in sea.js.
import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { abs, atan, attribute, cameraPosition, cos, cross, float, fract, length, max, mix, mx_noise_float, normalWorld, normalize, positionWorld, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { hash21, signal } from '../lib/backdrop-kit.js';
import { flockColour } from '../lib/flock.js';
import { SEEN, ease, land, landRules } from '../lib/land-kit.js';
import { BASALT, glowAt, molten } from '../lib/lava.js';

const GROUND = 0;
// The air over the land, thick with smoke: clear nearer than `from`, in world units from
// the camera, then paling with distance, to all but `left` of what it will ever be in
// `reach` further.
const HAZE = { from: 220, reach: 1500, left: 1 / Math.E };
// The river is lava between two cliffs, each this far from its middle line, in world units.
const HALF = 22;
// The volcano: where it stands in world x and z, how far its foot reaches, how high its
// rim stands and how far its foot sinks under the land, the crater's radius and depth,
// and how deep its flanks are cut by gullies, in this many round it.
const VOLCANO = { at: [-58, -640], foot: 330, high: 64, sunk: 4, crater: 22, deep: 9, gully: 0.09, gullies: 11 };
// How finely the volcano is drawn: rings out from its middle and points round it.
const VOLCANO_FINE = [72, 180];
// Where the ridge can be, and in front of it, the river runs straight along world z. Past
// `from` it bends away to the volcano's foot, swinging `sway` to either side of the
// straight way there once each way in `long`, easing into its bends over `over`.
const BENDS = { from: -170, sway: 34, long: 300, over: 160 };
const RUN = BENDS.from - VOLCANO.at[1];
// Its edge: the lava gives way to rock between these distances beyond a cliff's foot, along
// an edge that wanders this far either way, in patches this many to a world unit.
const VERGE = [-0.6, 0.6];
const RAGGED = 1.6;
const PATCHES = 0.25;
// Beyond the river a cliff rises this high, from the first of these distances beyond its
// edge to the second, and the crags begin to rise `RISE[0]` beyond and have all their
// height `RISE[1]` beyond.
const CLIFF = 7;
const CLIFF_OVER = [0.4, 4.5];
const RISE = [9, 170];
// The crags: each a long sharp ridge, `[x, z, phase, high]`, the world x and z of one
// ridge's length and where in it the ridge starts, and how high it stands.
const CRAGS = [[97, 41, 0.6, 26], [-53, 131, 2.4, 22], [161, -74, 4.1, 15], [-211, -117, 1.3, 18], [37, -61, 5.2, 7]];
// Sharp peaks further off: each a point `high` over `at`, with its foot `wide` from it.
const PEAKS = [
  { at: [-520, -820], wide: 300, high: 140 },
  { at: [380, -900], wide: 360, high: 170 },
  { at: [760, -420], wide: 300, high: 120 },
  { at: [-880, -300], wide: 320, high: 130 },
  { at: [-600, 520], wide: 360, high: 150 },
  { at: [620, 560], wide: 360, high: 140 },
];
// The crags give way to a plain round the volcano's foot, from this share of its reach to
// this one.
const PLAIN = [0.95, 1.4];
// Glowing fissures split the rock: in bands this many to a world unit, this narrow, glowing
// as hot as this.
const FISSURES = 0.009;
const FISSURE = 0.06;
const FISSURE_HEAT = 0.45;
// Lava pours down the volcano's flanks in streams, each from the crater to this share of
// the way down to its foot, at this angle round it (radians from world x, the camera's side
// being a quarter turn), wandering this far either way, `wide` across where it leaves the
// rim and widening this much with each world unit it runs down.
const STREAMS = [
  { angle: 1.3, down: 0.95, wander: 0.14, wide: 3.5 },
  { angle: 1.82, down: 0.7, wander: 0.17, wide: 3 },
  { angle: 2.4, down: 0.55, wander: 0.12, wide: 2.5 },
  { angle: 0.75, down: 0.5, wander: 0.15, wide: 2.5 },
];
const STREAM_WIDENS = 0.018;
// The light the lava throws: the colour things are lit by in a place lit from below by
// the lava, and how far its glow takes over what mirrors show below the horizon.
const LAVA_LIGHT = [1, 0.58, 0.4];
const UNDER_GLOW = 0.35;

// The eruption. Rocks thrown out of the crater: this many at most, each this big across,
// at most, thrown up this fast, in world units a second, and out to the side this fast,
// falling under this gravity. As many as this are thrown each second with no music, this
// many more at its loudest, and this many at once on a beat, and this many on a drop.
const BOMBS = 90;
const BOMB_SIZE = [0.7, 2.2];
const THROWN = [38, 62];
const THROWN_OUT = [4, 22];
const BOMB_GRAVITY = 26;
const BOMB_RATE = [2, 8];
const BOMB_BURST = 6;
const BOMB_DROP = 28;
// A beat as strong as this throws a burst.
const BEAT = 0.8;
// A rock is drawn stretched along its way by this much for each world unit a second it
// moves, and is as hot as this when it leaves and when it lands.
const STREAK = 0.07;
const BOMB_HEAT = [0.95, 0.45];
// The smoke: this many puffs, each rising for this many seconds from the crater up this
// far, blown this far to the side on the way, from this big across to this big.
const PUFFS = 90;
const PUFF_LIFE = 16;
const PUFF_RISE = 150;
const PUFF_BLOWN = [110, 0, 18];
const PUFF_SIZE = [26, 120];
// The smoke's own colour, and how much of the crater's glow lights it from under.
const SMOKE = [0.06, 0.05, 0.048];
const SMOKE_LIT = 0.3;

// How far the river's middle line is from world x 0 at the world z: numbers in, a number
// out, or nodes in, a node out.
export const middleAt = (z) => {
  const past = BENDS.from - z;
  if (past <= 0) return 0;
  const toward = ease(0, RUN, past);
  return VOLCANO.at[0] * toward + BENDS.sway * ease(0, BENDS.over, past) * (1 - ease(RUN * 0.6, RUN, past)) * Math.sin((past / BENDS.long) * 2 * Math.PI);
};
const middleOf = (z) => {
  const past = float(BENDS.from).sub(z).max(0);
  return smoothstep(0, RUN, past).mul(VOLCANO.at[0])
    .add(smoothstep(0, BENDS.over, past).mul(smoothstep(RUN * 0.6, RUN, past).oneMinus()).mul(sin(past.mul((2 * Math.PI) / BENDS.long))).mul(BENDS.sway));
};

// How high the volcano stands `r` from its middle, `angle` round it, over the land at its
// foot: its flanks falling away concave from the rim, cut into gullies, and the crater.
export function volcanoAt(r, angle) {
  const { foot, high, sunk, crater, deep, gully, gullies } = VOLCANO;
  if (r >= foot) return -sunk;
  if (r < crater) return high - deep * (1 - (r / crater) ** 2);
  const down = (r - crater) / (foot - crater);
  const cut = 1 - gully * ease(crater, foot * 0.5, r) * (0.5 + 0.5 * Math.sin(angle * gullies + 2 * Math.sin(angle * 3)));
  return -sunk + (high + sunk) * (1 - down) ** 1.7 * cut;
}

// How far through each crag a step in world x and z goes, in radians, its phase and how
// high it stands.
const RIDGES = CRAGS.map(([wx, wz, phase, tall]) => [(wx / (wx * wx + wz * wz)) * Math.PI, (wz / (wx * wx + wz * wz)) * Math.PI, phase, tall]);

// The land's height at the world x, z: level along the river, cliffs beside it, the crags
// beyond them, easing down to a plain round the volcano, and the peaks far off. The volcano
// itself is drawn apart from the land, more finely.
export function hellAt(x, z) {
  const out = Math.abs(x - middleAt(z)) - HALF;
  if (out <= 0) return GROUND;
  let high = CLIFF * ease(CLIFF_OVER[0], CLIFF_OVER[1], out);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise > 0) {
    let crags = 0;
    for (let i = 0; i < RIDGES.length; i++) {
      const ridge = 1 - Math.abs(Math.sin(x * RIDGES[i][0] + z * RIDGES[i][1] + RIDGES[i][2]));
      crags += RIDGES[i][3] * ridge * ridge;
    }
    for (let i = 0; i < PEAKS.length; i++) {
      const peak = PEAKS[i];
      const dx = x - peak.at[0];
      const dz = z - peak.at[1];
      const square = dx * dx + dz * dz;
      if (square < peak.wide * peak.wide) crags += peak.high * (1 - Math.sqrt(square) / peak.wide) ** 1.6;
    }
    const vx = x - VOLCANO.at[0];
    const vz = z - VOLCANO.at[1];
    const plain = ease(VOLCANO.foot * PLAIN[0], VOLCANO.foot * PLAIN[1], Math.sqrt(vx * vx + vz * vz));
    high += crags * rise * plain;
  }
  return GROUND + high;
}

// The volcano's mesh, its points `r` from its middle at `angle`, finest near the rim.
function volcano() {
  const [RINGS, ROUND] = VOLCANO_FINE;
  const position = [];
  const normal = [];
  const index = [];
  const point = (r, angle) => [VOLCANO.at[0] + Math.cos(angle) * r, volcanoAt(r, angle), VOLCANO.at[1] + Math.sin(angle) * r];
  for (let ring = 0; ring <= RINGS; ring++) {
    const r = VOLCANO.foot * (ring / RINGS) ** 1.4;
    for (let step = 0; step <= ROUND; step++) {
      const angle = (step / ROUND) * 2 * Math.PI;
      const p = point(r, angle);
      position.push(...p);
      // The slope, read a little way either side, out and round.
      const dr = 0.6;
      const a = point(r + dr, angle);
      const b = point(Math.max(r - dr, 0), angle);
      const c = point(r, angle + dr / Math.max(r, 1));
      const d = point(r, angle - dr / Math.max(r, 1));
      const u = new Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const v = new Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2]);
      const n = r < 1e-3 ? new Vector3(0, 1, 0) : v.cross(u).normalize();
      if (n.y < 0) n.negate();
      normal.push(n.x, n.y, n.z);
      if (ring === RINGS || step === ROUND) continue;
      const i = ring * (ROUND + 1) + step;
      const j = i + ROUND + 1;
      index.push(i, i + 1, j, i + 1, j + 1, j);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex(index);
  return geometry;
}

// The smoke's puffs, as one geometry: a square for each, its corners `corner`, -1 to 1,
// and the puff's own number, 0 to 1, `which`. Where a puff is is worked out as it is drawn.
function puffs() {
  const corner = [];
  const which = [];
  for (let n = 0; n < PUFFS; n++) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      corner.push(x, y);
      which.push(n / PUFFS);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(corner.length * 1.5), 3));
  geometry.setAttribute('corner', new BufferAttribute(new Float32Array(corner), 2));
  geometry.setAttribute('which', new BufferAttribute(new Float32Array(which), 1));
  return geometry;
}

export default {
  name: 'hellscape',
  shapes: ['flat'],
  lines: ['lava'],
  objects: ['skulls', 'spires', 'ribs', 'balls', 'cubes', 'torus', 'tubecube'],
  backdrops: ['cinders', 'eclipse', 'dusk', 'retrosun', 'nebula', 'smokies', 'gasgiant', 'plain', 'aurora', 'stargazer', 'glyphfall', 'moons', 'summer', 'daydream'],
  rules: landRules(GROUND),
  // Seen from low over the river and a little to one side, close enough that the ridge
  // fills about half the picture, with the volcano behind it.
  layout: { sleeve: false, azimuth: 9.1, tilt: 5, framing: 19.05, target: [-0.4, 4.4, -4.24], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  build: (s) => {
    const bass = signal(s.signals, 'bass');
    // How hot the ground is: the river, the lava that has run out over its edge, and the
    // fissures in the rock.
    const heatAt = (world) => {
      const wander = mx_noise_float(vec3(world.x.mul(PATCHES), 0, world.z.mul(PATCHES))).mul(RAGGED);
      const out = abs(world.x.sub(middleOf(world.z))).sub(HALF).add(wander);
      const river = smoothstep(VERGE[1], VERGE[0], out);
      const split = abs(mx_noise_float(vec3(world.x.mul(FISSURES), 1.7, world.z.mul(FISSURES))));
      return max(river, smoothstep(FISSURE, 0, split).mul(FISSURE_HEAT));
    };
    const finish = (given) => molten({ ...given, heat: heatAt(given.world), time: s.time, bass });
    const made = land(s, { heightAt: hellAt, ground: GROUND, fibre: BASALT, haze: HAZE, finish });

    // Things are lit warm, as by the lava, and what mirrors them shows its glow below the
    // horizon.
    const light = { ...made.ridge.light, colour: made.ridge.light.colour.clone().setRGB(...LAVA_LIGHT) };
    const skyAlong = made.ridge.sky;
    const sky = (d, blur = null) => mix(skyAlong(d, blur), glowAt(float(0.6)).mul(UNDER_GLOW), smoothstep(0, 0.05, d.y.negate()));

    // The volcano, its streams of lava and its crater burning.
    const from = vec2(positionWorld.x.sub(VOLCANO.at[0]), positionWorld.z.sub(VOLCANO.at[1]));
    const r = length(from);
    const round = atan(from.y, from.x);
    let streams = float(0);
    for (const { angle, down, wander, wide } of STREAMS) {
      const way = float(angle).add(sin(r.mul(0.023).add(angle * 7)).mul(wander));
      const across = abs(fract(round.sub(way).div(2 * Math.PI).add(0.5)).sub(0.5)).mul(2 * Math.PI).mul(r);
      const ends = VOLCANO.crater + (VOLCANO.foot - VOLCANO.crater) * down;
      const reach = smoothstep(ends * 0.7, ends, r).oneMinus();
      const width = r.mul(STREAM_WIDENS).add(wide);
      streams = max(streams, smoothstep(width.mul(0.35), width, across).oneMinus().mul(reach));
    }
    const crater = smoothstep(VOLCANO.crater * 0.9, VOLCANO.crater * 1.04, r).oneMinus();
    const heat = max(max(streams, crater), heatAt(positionWorld).mul(smoothstep(VOLCANO.foot * 0.75, VOLCANO.foot, r)));
    const burning = new MeshBasicNodeMaterial();
    burning.colorNode = made.ridge.air(molten({
      world: positionWorld, normal: normalWorld, colour: flockColour(BASALT, positionWorld), sky: skyAlong,
      heat, lift: max(crater.mul(bass.mul(0.5).add(0.5)), streams.mul(0.75)), time: s.time, bass,
    }));
    const mountain = new Mesh(volcano(), burning);
    mountain.frustumCulled = false;

    // The rocks it throws up, each stretched along its way, cooling as it flies.
    const top = new Vector3(VOLCANO.at[0], VOLCANO.high, VOLCANO.at[1]);
    const cooling = new Float32Array(BOMBS);
    const rock = new IcosahedronGeometry(0.5, 1);
    const cools = new InstancedBufferAttribute(cooling, 1).setUsage(DynamicDrawUsage);
    rock.setAttribute('cooling', cools);
    const thrownMaterial = new MeshBasicNodeMaterial();
    const flicker = sin(s.time.mul(17).add(positionWorld.x.mul(0.7))).mul(0.12).add(0.88);
    thrownMaterial.colorNode = made.ridge.air(glowAt(mix(float(BOMB_HEAT[0]), float(BOMB_HEAT[1]), attribute('cooling', 'float'))).mul(flicker));
    const thrown = new InstancedMesh(rock, thrownMaterial, BOMBS);
    thrown.frustumCulled = false;
    thrown.count = 0;
    const bombs = Array.from({ length: BOMBS }, () => ({ live: false, at: new Vector3(), way: new Vector3(), size: 1, age: 0, flight: 1 }));
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const stretch = new Vector3();
    const ahead = new Vector3(0, 0, 1);
    const heading = new Vector3();
    let owed = 0;
    let since = 0;
    let dropped = 0;
    const launch = () => {
      const bomb = bombs.find((b) => !b.live);
      if (!bomb) return;
      const angle = Math.random() * 2 * Math.PI;
      const out = THROWN_OUT[0] + Math.random() * (THROWN_OUT[1] - THROWN_OUT[0]);
      const up = THROWN[0] + Math.random() * (THROWN[1] - THROWN[0]);
      const start = Math.random() * VOLCANO.crater * 0.4;
      bomb.at.set(top.x + Math.cos(angle) * start, top.y - VOLCANO.deep * 0.5, top.z + Math.sin(angle) * start);
      bomb.way.set(Math.cos(angle) * out, up, Math.sin(angle) * out);
      bomb.size = BOMB_SIZE[0] + Math.random() ** 2 * (BOMB_SIZE[1] - BOMB_SIZE[0]);
      bomb.age = 0;
      bomb.flight = (2 * up) / BOMB_GRAVITY;
      bomb.live = true;
    };
    const erupt = (dt) => {
      if (!(dt > 0)) return;
      const level = s.signals.level?.value ?? 0;
      owed += dt * (BOMB_RATE[0] + BOMB_RATE[1] * level);
      since += dt;
      if ((s.signals.beat?.value ?? 0) > BEAT && since > 0.25) {
        owed += BOMB_BURST;
        since = 0;
      }
      const drop = s.signals.drop?.value ?? 0;
      if (drop > 0.95 && dropped <= 0.95) owed += BOMB_DROP;
      dropped = drop;
      for (; owed >= 1; owed -= 1) launch();
      let last = 0;
      bombs.forEach((bomb, i) => {
        if (bomb.live) {
          bomb.way.y -= BOMB_GRAVITY * dt;
          bomb.at.addScaledVector(bomb.way, dt);
          bomb.age += dt;
          const r = Math.hypot(bomb.at.x - top.x, bomb.at.z - top.z);
          const angle = Math.atan2(bomb.at.z - top.z, bomb.at.x - top.x);
          if (bomb.way.y < 0 && bomb.at.y < Math.max(volcanoAt(r, angle), hellAt(bomb.at.x, bomb.at.z))) bomb.live = false;
        }
        if (!bomb.live) {
          matrix.makeScale(0, 0, 0);
        } else {
          const speed = bomb.way.length();
          heading.copy(bomb.way).normalize();
          turn.setFromUnitVectors(ahead, heading);
          stretch.set(bomb.size, bomb.size, bomb.size * (1 + speed * STREAK));
          matrix.compose(bomb.at, turn, stretch);
          last = i + 1;
        }
        cooling[i] = Math.min(bomb.age / bomb.flight, 1);
        thrown.setMatrixAt(i, matrix);
      });
      thrown.count = last;
      thrown.instanceMatrix.needsUpdate = true;
      cools.needsUpdate = true;
    };

    // The smoke: puffs rising from the crater and spreading, blown to one side, lit from
    // under by the crater's glow, each always turned to whatever camera is drawing it.
    const which = attribute('which', 'float');
    const corner = attribute('corner', 'vec2');
    const age = fract(s.time.div(PUFF_LIFE).add(which.mul(7.31)));
    const sway = vec3(sin(age.mul(5).add(which.mul(40))), 0, cos(age.mul(4).add(which.mul(31)))).mul(age.mul(12));
    const middle = vec3(top.x, top.y - 2, top.z).add(vec3(...PUFF_BLOWN).mul(age.pow(1.4))).add(vec3(0, age.pow(0.75).mul(PUFF_RISE), 0)).add(sway);
    const size = mix(float(PUFF_SIZE[0]), float(PUFF_SIZE[1]), age.pow(0.6)).mul(hash21(vec2(which, 3.3)).mul(0.4).add(0.8));
    const toward = normalize(cameraPosition.sub(middle));
    const right = normalize(cross(vec3(0, 1, 0), toward));
    const up = cross(toward, right);
    const smoke = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    smoke.positionNode = middle.add(right.mul(corner.x).add(up.mul(corner.y)).mul(size.mul(0.5)));
    const soft = smoothstep(1, 0.2, length(corner)).mul(mx_noise_float(vec3(corner.mul(1.7), which.mul(9))).mul(0.25).add(0.75));
    const litFromUnder = age.oneMinus().pow(6).mul(SMOKE_LIT).mul(bass.mul(0.6).add(0.7));
    smoke.colorNode = made.ridge.air(vec3(...SMOKE).add(glowAt(float(0.62)).mul(litFromUnder)));
    smoke.opacityNode = soft.mul(smoothstep(0, 0.06, age)).mul(smoothstep(1, 0.5, age)).mul(0.72);
    const column = new Mesh(puffs(), smoke);
    column.frustumCulled = false;

    const object = new Group();
    object.add(made.object, mountain, thrown, column);
    return {
      ...made,
      object,
      ridge: { ...made.ridge, light, sky },
      frame(tick) {
        made.frame(tick);
        erupt(tick?.dt ?? 0);
      },
      dispose() {
        made.dispose();
        for (const mesh of [mountain, thrown, column]) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
        thrown.dispose();
      },
    };
  },
};
