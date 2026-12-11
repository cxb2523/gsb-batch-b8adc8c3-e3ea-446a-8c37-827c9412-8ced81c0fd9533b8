// The gems of the note highway: low domes in their lanes' colours, riding the board towards
// the strike line half way between its beat bars, under the ridge's rows. They come out of
// the far end, where they grow from nothing, and go at the string, where each lights its
// target for a moment. They are picked at random and follow no music. They have no weight
// and touch nothing.
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, Quaternion, SphereGeometry, Vector3 } from 'three/webgpu';
import { attribute, dot, length, mix, normalWorld, normalize, positionGeometry, select, smoothstep, varying, vec3 } from 'three/tsl';
import { hex } from '../lib/colour.js';
import { BAR, FRETS, HALF, LANE, LANES, UNDER } from '../lib/frets.js';
import { createGems } from '../lib/gems.js';
import { advance, now, run } from '../lib/highway-run.js';

// The most gems there can be on the board.
const MOST = 24;
// A gem's radius and height, in world units.
const NOTE = 1.05;
const TALL = 0.3;
// How strongly a gem is drawn over the board: the rest of it is the board's own tone.
const FAINT = 0.6;
// How much more strongly on a light background, where a pale board swallows them.
const LIGHT_MORE = 0.3;
// The share of the board's length, at its far end, over which a gem grows to its size.
const GROWS = 0.28;
// Where the light on the gems comes from.
const KEY = [0.35, 1, 0.55];
// How far the colours are deepened towards black on a light background.
const DEEPEN = 0.2;

export default {
  name: 'notes',
  most: MOST,
  weightless: true,
  chance: 1,
  build: (o) => {
    // The light/dark switch: in an object's context `light` is the scene's key light.
    const { light } = o.shared;
    // A dome: the top half of a ball, pressed flat.
    const geometry = new SphereGeometry(1, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    geometry.scale(NOTE, TALL, NOTE);
    geometry.computeVertexNormals();
    const lanes = new Float32Array(MOST);
    const laneOf = new InstancedBufferAttribute(lanes, 1).setUsage(DynamicDrawUsage);
    geometry.setAttribute('gemLane', laneOf);

    const lane = varying(attribute('gemLane', 'float'));
    const fret = FRETS.map((colour) => vec3(hex(colour))).reduce((picked, colour, i) => (i === 0 ? colour : select(lane.greaterThan(i - 0.5), colour, picked)));
    const own = mix(fret, vec3(0), light.mul(DEEPEN));
    // From the middle of the dome out to its edge, 0 to 1: a white cap, the colour, a pale rim.
    const outward = length(varying(positionGeometry.xz)).div(NOTE);
    const shade = dot(normalize(normalWorld), normalize(vec3(...KEY))).mul(0.5).add(0.5);
    const body = mix(own, vec3(0.86), smoothstep(0.76, 0.82, outward).mul(0.75));
    const capped = mix(body, mix(vec3(1), vec3(0.12), light), smoothstep(0.4, 0.34, outward));
    const board = mix(vec3(0.03, 0.032, 0.04), vec3(0.9, 0.9, 0.88), light);
    const material = new MeshBasicNodeMaterial();
    // Charged, they stand out from the board a little more.
    material.colorNode = mix(board, capped.mul(shade.mul(0.6).add(0.55)), light.mul(LIGHT_MORE).add(FAINT).min(1));
    const mesh = new InstancedMesh(geometry, material, MOST);
    mesh.frustumCulled = false;
    mesh.count = 0;

    const gems = createGems({ lanes: LANES, bar: BAR });
    const matrix = new Matrix4();
    const at = new Vector3();
    const size = new Vector3();
    const upright = new Quaternion();
    const { rows, spacing, speed } = o.ridge.u;
    let count = 0;

    return {
      object: mesh,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), MOST);
      },
      // Told to go, the gems on the board ride on to the string, and the last target's
      // flash dies away.
      leaving: () => gems.busy(),
      frame(tick) {
        advance(tick.seconds, { rows: rows.value, spacing: spacing.value, speed: speed.value });
        gems.step({ total: now.total, long: now.long, count, dt: now.dt });
        gems.list.forEach((gem, i) => {
          // Out of the far end it grows from nothing, eased.
          const share = Math.min(Math.max((now.long + gem.z) / (now.long * GROWS), 0), 1);
          const grown = share * share * (3 - 2 * share);
          at.set(-HALF + (gem.lane + 0.5) * LANE, -UNDER, gem.z);
          size.set(grown, grown, grown);
          mesh.setMatrixAt(i, matrix.compose(at, upright, size));
          lanes[i] = gem.lane;
        });
        mesh.count = gems.list.length;
        mesh.instanceMatrix.needsUpdate = true;
        laneOf.needsUpdate = true;
        run.flashes.forEach((flash, i) => { flash.value = gems.flashes[i]; });
      },
      dispose() {
        geometry.dispose();
        material.dispose();
        mesh.dispose();
      },
    };
  },
};
