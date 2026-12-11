// Landers set down on the plain: each a squat eight-sided stage wrapped in foil, standing
// on four splayed legs over its engine's bell, with a cabin on top of it and a dish on a
// mast. Under the scene's one light each throws a shadow of its own shape along the
// ground. They have no weight and touch nothing.
import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, Group, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mix, positionLocal, select, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';

// A lander 1 tall, standing on the origin. Its lower stage: how far out its eight sides
// stand, and the heights of its underside and its top.
const STAGE = { out: 0.3, from: 0.3, to: 0.5 };
// Its legs, four of them: each runs from the stage's side, at this height, out and down to
// a round pad this far from the middle and this wide, and is braced from the stage's
// underside to this share of the way down it. How thick the legs and braces are.
const LEG = { from: 0.44, out: 0.56, pad: 0.075, braced: 0.6, thick: 0.014 };
// Its engine's bell, under the stage: how wide at its throat and at its mouth, and how
// far above the ground its mouth hangs.
const BELL = { throat: 0.045, mouth: 0.12, clear: 0.13 };
// Its cabin, six-sided: how far out its sides stand at its foot and at its shoulder, the
// height of its shoulder, and of its roof, which is this far out.
const CABIN = { foot: 0.22, shoulder: 0.2, to: 0.74, roof: 0.82, top: 0.1 };
// The cabin's porch, a box on its front: how wide, tall and deep.
const PORCH = [0.2, 0.15, 0.12];
// Its dish: how wide, on a mast that stands this far from the middle and reaches this high.
const DISH = { wide: 0.2, at: 0.12, high: 0.95 };
// What each part is painted, by its number: the foil, which takes this much of the
// palette's middle colour, the cabin, the legs and mast, and the bell.
const FOIL = [0.86, 0.6, 0.2];
const FOIL_DYED = 0.3;
const CABIN_GREY = [0.74, 0.75, 0.77];
const STRUT_GREY = [0.3, 0.3, 0.32];
const BELL_GREY = [0.09, 0.09, 0.1];
// A lander's shadow lies this far above the ground, in world units, and is this dark.
const SHADOW_LIFT = 0.03;
const SHADOW = 0.006;
// Each lander: where it stands, its height in world units, and how far it is turned.
const PLACES = [
  { at: [20.5, 0, -25], size: 7, turn: 0.6 },
  { at: [-13, 0, -112], size: 10, turn: -0.8 },
  { at: [22, 0, -78], size: 8.5, turn: 2.2 },
];

// The geometry `geometry` as part number `part`, in flat faces.
function as(part, geometry) {
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  flat.deleteAttribute('uv');
  flat.computeVertexNormals();
  flat.setAttribute('part', new BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(part), 1));
  return flat;
}

// A rod `thick` through from the point `from` to the point `to`.
function rod(from, to, thick) {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  const long = way.length();
  return new CylinderGeometry(thick, thick, long, 6)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize()))
    .translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2);
}

// The lander, standing on the origin, 1 tall.
function lander() {
  const parts = [];
  parts.push(as(0, new CylinderGeometry(STAGE.out, STAGE.out, STAGE.to - STAGE.from, 8).translate(0, (STAGE.from + STAGE.to) / 2, 0)));
  for (let leg = 0; leg < 4; leg++) {
    const round = (leg / 4) * Math.PI * 2 + Math.PI / 4;
    const [x, z] = [Math.cos(round), Math.sin(round)];
    const top = [x * STAGE.out * 0.9, LEG.from, z * STAGE.out * 0.9];
    const foot = [x * LEG.out, 0.02, z * LEG.out];
    const knee = top.map((from, axis) => from + (foot[axis] - from) * LEG.braced);
    parts.push(as(2, rod(top, foot, LEG.thick)));
    parts.push(as(2, rod([x * STAGE.out * 0.8, STAGE.from, z * STAGE.out * 0.8], knee, LEG.thick * 0.8)));
    parts.push(as(2, new CylinderGeometry(LEG.pad, LEG.pad, 0.02, 12).translate(foot[0], 0.01, foot[2])));
  }
  parts.push(as(3, new CylinderGeometry(BELL.throat, BELL.mouth, STAGE.from - BELL.clear, 14).translate(0, (STAGE.from + BELL.clear) / 2, 0)));
  parts.push(as(1, new CylinderGeometry(CABIN.shoulder, CABIN.foot, CABIN.to - STAGE.to, 6).translate(0, (STAGE.to + CABIN.to) / 2, 0)));
  parts.push(as(1, new CylinderGeometry(CABIN.top, CABIN.shoulder, CABIN.roof - CABIN.to, 6).translate(0, (CABIN.to + CABIN.roof) / 2, 0)));
  parts.push(as(1, new BoxGeometry(...PORCH).translate(0, STAGE.to + PORCH[1] / 2, CABIN.foot * 0.8 + PORCH[2] / 2)));
  parts.push(as(2, rod([DISH.at, CABIN.to, -DISH.at], [DISH.at, DISH.high, -DISH.at], LEG.thick * 0.7)));
  parts.push(as(1, new ConeGeometry(DISH.wide / 2, DISH.wide * 0.3, 14).rotateZ(-0.9).translate(DISH.at + 0.02, DISH.high, -DISH.at)));
  parts.push(as(2, rod([-DISH.at, CABIN.roof, 0], [-DISH.at, 1, 0], LEG.thick * 0.4)));
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'landers',
  most: PLACES.length,
  weightless: true,
  chance: 0.5,
  build: (o) => {
    const part = attribute('part', 'float');
    const foil = mix(vec3(...FOIL), o.stops[1], FOIL_DYED);
    const colour = select(part.lessThan(0.5), foil, select(part.lessThan(1.5), vec3(...CABIN_GREY), select(part.lessThan(2.5), vec3(...STRUT_GREY), vec3(...BELL_GREY))));
    const geometry = lander();
    const landers = standing(o, geometry, shiny(o, { colour, gloss: 0 }), PLACES);

    // The shadow: the lander itself again, every point of it carried along the light's way
    // down onto the ground.
    const sun = vec3(o.light.direction.x, o.light.direction.y, o.light.direction.z);
    const floor = (o.rules?.ground ?? 0) + SHADOW_LIFT;
    const dark = new MeshBasicNodeMaterial();
    dark.positionNode = positionLocal.sub(sun.mul(positionLocal.y.sub(floor).max(0).div(sun.y)));
    dark.colorNode = vec3(SHADOW);
    const shadows = standing(o, geometry.clone(), { material: dark, plain: dark }, PLACES);

    const object = new Group();
    object.add(shadows.object, landers.object);
    return {
      object,
      setCount(n) {
        landers.setCount(n);
        shadows.setCount(n);
      },
      leaving: () => landers.leaving(),
      frame(tick) {
        landers.frame(tick);
        shadows.frame(tick);
      },
      dispose() {
        landers.dispose();
        shadows.dispose();
      },
    };
  },
};
