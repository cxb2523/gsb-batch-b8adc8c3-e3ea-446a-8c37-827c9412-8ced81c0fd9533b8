// A note highway, as a rhythm guitar game lays one out: a long board of five lanes running
// away from the camera, with a strike line across its near end. The ridge's live row is the
// string stretched over the strike line, and its older rows travel back up the board,
// while the board itself and its beat bars scroll the other way, towards the string, and
// pass under the rows. Each lane has a target on the strike line, lit by the music over it.
// Nothing is played and nothing is scored. The board's scroll is kept in lib/highway-run.js,
// not here, since this is built again at every change of look.
//
// What a scene takes is listed by slot, as in sea.js.
import { BoxGeometry, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { abs, clamp, exp, float, floor, fract, hash, int, length, min, mix, normalWorld, positionView, positionWorld, select, smoothstep, vec2, vec3 } from 'three/tsl';
import { hex } from '../lib/colour.js';
import { BAR, FRETS, FRONT, HALF, LANE, LANES, RAIL, UNDER } from '../lib/frets.js';
import { advance, now, restart, run } from '../lib/highway-run.js';

// The rails stand up from the board as kerbs: how far their tops are above the foot of
// the rows, and how far their inner walls reach in over the rows' ends, so that a row
// runs into the kerb and never lies across it, in world units.
const KERB = 0.45;
const INSET = 0.2;
// The targets on the strike line: their radius, in world units.
const TARGET = 1.3;
// How far the lane colours are deepened towards black on a light background.
const DEEPEN = 0.2;

export default {
  name: 'highway',
  shapes: ['flat'],
  lines: ['string'],
  objects: ['notes'],
  // The board is a picture more than a place: it takes every backdrop, drawn flat on the
  // screen behind it as with no scene, and counts as one of the 2D looks.
  sky: 'screen',
  flat: true,
  // Seen from above and behind the string, looking up the board.
  layout: { sleeve: false, tilt: 24, framing: 23, target: [0, 0.5, -5.5], reach: 700, orbit: { azimuth: [-50, 50], polar: [35, 85] } },
  build: (s) => {
    // What is behind the board: the sky's picture at this pixel, which the far end fades into.
    const behind = s.sky?.ground ?? s.background;
    const { travel, long, flashes } = run;

    const x = positionWorld.x;
    const z = positionWorld.z;
    const out = abs(x);
    // Lines keep a little width however far off they are, so they do not break up.
    const thin = positionView.z.negate().mul(0.0012);
    // Where a point is on the scrolling board: what is at `p` now was further back before.
    const p = z.sub(travel);

    const across = x.add(HALF).div(LANE);
    const lane = clamp(floor(across), 0, LANES - 1);
    const inLane = across.sub(lane);
    const side = inLane.sub(0.5).mul(LANE);
    const onBoard = smoothstep(HALF + 0.02, HALF - 0.02, out);
    // One of five values, by the lane this pixel is in.
    const byLane = (values) => values.reduce((picked, value, i) => (i === 0 ? value : select(lane.greaterThan(i - 0.5), value, picked)));

    const fret = mix(byLane(FRETS.map((colour) => vec3(hex(colour)))), vec3(0), s.light.mul(DEEPEN));
    const gem = fret;

    // The board: dark and brushed along its length, with faint chevrons that scroll; on a
    // light background, pale with dark marks.
    const dark = mix(vec3(0.03, 0.032, 0.04), vec3(0.9, 0.9, 0.88), s.light);
    const line = mix(vec3(0.32, 0.33, 0.36), vec3(0.34, 0.34, 0.36), s.light);
    const brushed = hash(floor(x.mul(26)).add(512)).sub(0.5).mul(0.02);
    const chevron = smoothstep(0.1, 0.03, abs(fract(p.add(out.mul(0.8)).div(BAR / 2)).sub(0.5))).mul(mix(0.018, -0.03, s.light));
    let board = dark.add(brushed).add(chevron);

    // Lane lines, and the beat bars across them, every fourth one heavy.
    const toEdge = min(inLane, inLane.oneMinus()).mul(LANE);
    const lanes = smoothstep(thin.add(0.09), thin.add(0.03), toEdge);
    const beat = p.div(BAR);
    const heavy = select(floor(beat.add(0.5)).mod(4).lessThan(0.5), float(1), float(0));
    const toBar = abs(fract(beat.add(0.5)).sub(0.5)).mul(BAR);
    const bars = smoothstep(thin.add(mix(0.07, 0.16, heavy)), thin.add(mix(0.02, 0.1, heavy)), toBar).mul(mix(0.45, 1, heavy));
    const marks = line;
    board = mix(board, marks, lanes.max(bars).mul(0.8));

    // The strike line and its targets: a ring in the lane's colour round a metal collar
    // and a well, the well lit by the live row's level over it and by a gem arriving.
    const strike = smoothstep(thin.add(0.14), thin.add(0.07), abs(z));
    board = mix(board, mix(marks, vec3(0.75), mix(0.5, 0, s.light)), strike.mul(0.9));
    const fromTarget = length(vec2(side, z));
    const level = s.ridge.levelAt(lane.add(0.5).div(LANES), int(0));
    const flash = byLane(flashes);
    const ring = smoothstep(TARGET, TARGET - 0.06, fromTarget).mul(smoothstep(TARGET * 0.72, TARGET * 0.78, fromTarget));
    const collar = smoothstep(TARGET * 0.7, TARGET * 0.66, fromTarget).mul(smoothstep(TARGET * 0.42, TARGET * 0.48, fromTarget));
    const well = smoothstep(TARGET * 0.42, TARGET * 0.38, fromTarget);
    board = mix(board, vec3(0.025), smoothstep(TARGET, TARGET - 0.06, fromTarget));
    board = mix(board, gem.mul(level.mul(1.2).add(0.75)), ring);
    board = mix(board, vec3(0.55, 0.56, 0.6), collar);
    const lit = smoothstep(0.15, 0.6, level).max(flash);
    board = mix(board, mix(vec3(0.06), mix(gem, vec3(1), flash.mul(0.5).add(0.4)).mul(1.5), lit), well);
    // A gem arriving throws a ring of light out past its target for a moment.
    const burst = exp(fromTarget.sub(TARGET * 1.25).div(0.3).pow(2).negate()).mul(flash);
    board = board.add(gem.mul(burst).mul(s.light.oneMinus()));

    // The rails down the sides: a rounded strip of dull metal.
    const onRail = out.sub(HALF).div(RAIL);
    const rail = mix(mix(vec3(0.05), vec3(0.45), s.light), mix(vec3(0.3, 0.31, 0.34), vec3(0.8), s.light), exp(onRail.sub(0.35).div(0.22).pow(2).negate()));
    const colour = mix(rail, board, onBoard);

    // The far end goes over to the sky, a little past the last of the rows, and the board
    // ends there: one unit long as made, from its near end back, and stretched each frame.
    const gone = smoothstep(long.mul(0.72), long, z.negate());
    const material = new MeshBasicNodeMaterial();
    material.colorNode = mix(colour, behind, gone);
    const geometry = new PlaneGeometry((HALF + RAIL) * 2, 1);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, 0, -0.5);
    const plane = new Mesh(geometry, material);
    plane.position.y = -UNDER;
    plane.frustumCulled = false;

    // The kerbs: dull metal, their tops rounded by a highlight and their walls in shade.
    const kerbMaterial = new MeshBasicNodeMaterial();
    const top = mix(mix(vec3(0.05), vec3(0.45), s.light), mix(vec3(0.3, 0.31, 0.34), vec3(0.8), s.light), exp(out.sub(HALF - INSET).div(RAIL + INSET).sub(0.4).div(0.25).pow(2).negate()));
    kerbMaterial.colorNode = mix(mix(top.mul(0.45), top, smoothstep(0.3, 0.7, normalWorld.y)), behind, gone);
    const kerbGeometry = new BoxGeometry(RAIL + INSET, UNDER + KERB, 1);
    kerbGeometry.translate(0, (KERB - UNDER) / 2, -0.5);
    const kerbs = [-1, 1].map((sign) => {
      const kerb = new Mesh(kerbGeometry, kerbMaterial);
      kerb.position.x = sign * (HALF - INSET + (RAIL + INSET) / 2);
      kerb.frustumCulled = false;
      return kerb;
    });
    // Lays the board and its kerbs out from their near end to `long` past the strike line.
    const stretch = () => {
      for (const part of [plane, ...kerbs]) {
        part.position.z = FRONT;
        part.scale.z = FRONT + now.long;
      }
    };
    stretch();

    const object = new Group();
    object.add(plane, ...kerbs);

    const { rows, spacing, speed } = s.ridge.u;
    return {
      object,
      // The run starts again each time the scene is entered, not each time it is built.
      ridge: { entered: restart },
      frame: (tick) => {
        advance(tick.seconds, { rows: rows.value, spacing: spacing.value, speed: speed.value });
        stretch();
      },
      dispose() {
        geometry.dispose();
        kerbGeometry.dispose();
        kerbMaterial.dispose();
        material.dispose();
      },
    };
  },
};
