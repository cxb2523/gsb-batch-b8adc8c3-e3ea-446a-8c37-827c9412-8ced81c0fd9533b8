// Great cubes of glass afloat over the scene's ground, turning slowly over, as the early
// ray-traced pictures had them: each bends what is seen through it, works out for every
// pixel the way a ray of light passes through the cube and out again, splits white light
// a little into its colours, and mirrors the scene in its faces. They have no weight and
// touch nothing.
import { BoxGeometry, Group, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { cameraPosition, clamp, dot, exp, float, min, mix, modelWorldMatrix, modelWorldMatrixInverse, normalLocal, normalWorld, normalize, positionLocal, positionWorld, reflect, refract, select, sign, vec3, vec4 } from 'three/tsl';
import { calmSky } from '../lib/line-metal.js';

// How far the glass bends red, green and blue light: each colour's own index of
// refraction, a little apart, so that edges seen through the cube are fringed with colour.
const BENDS = [1.46, 1.5, 1.545];
// A ray that meets a face from inside too squarely to leave is mirrored back in: it is
// followed over this many such turns before it is let out wherever it is.
const TURNS = 2;
// How much of what is round it a face mirrors head on; at a glance it mirrors everything.
const MIRRORED = 0.07;
// The glass takes the palette's middle colour: this much of the light is lost to it over
// the length of an edge.
const DYED = 0.12;
// How tight the key light's spark is on a face, and how bright.
const SPARK_POWER = 220;
const SPARK = 1.8;
// How quickly a cube grows into the scene and shrinks out of it, as a share of the way a
// second.
const GROWS = 2.5;
// How far a cube rises and falls on the bass, as a share of its edge.
const BOBS = 0.12;
// Each cube: where it hangs and its edge, in world units; the axis it turns about and the
// seconds a turn takes; how far it wanders each way, and the seconds a round of its
// wandering takes.
const PLACES = [
  { at: [-13, 10.5, -22], size: 4.6, axis: [0.3, 1, 0.2], period: 34, wander: [1, 0.4, 1.5], round: 70 },
  { at: [11, 5.6, -30], size: 4.8, axis: [1, 0.6, -0.3], period: 46, wander: [2, 0.6, 2.5], round: 96 },
  { at: [-17, 8, -62], size: 7, axis: [-0.2, 0.7, 1], period: 60, wander: [3, 1, 4], round: 130 },
  { at: [21, 6.5, -52], size: 5.5, axis: [0.6, 1, 0.5], period: 40, wander: [2, 0.6, 2.5], round: 84 },
];

// What a cube of glass shows at this pixel. `seen(d, from)` is what the scene shows along
// the direction `d` from the world point `from`. For the fragment stage, on a cube whose
// faces stand half a unit from its middle.
function glass(o, seen) {
  const along = normalize(positionWorld.sub(cameraPosition));
  // The eye's ray as the cube has it, in its own space, where its faces are square to
  // the axes.
  const ray = normalize(modelWorldMatrixInverse.mul(vec4(along, 0)).xyz);
  const face = normalize(normalLocal);

  // The way out for light of one colour, bent on its way in by `bend`: where it leaves
  // the cube, which way, and how far it went inside.
  const through = (bend) => {
    let at = positionLocal;
    let way = refract(ray, face, 1 / bend);
    const legs = [];
    for (let turn = 0; turn <= TURNS; turn++) {
      // How far along its way each pair of faces is met, and the nearest: the face it
      // meets, whose normal points out along that axis.
      const safe = way.add(1e-6);
      const far = sign(safe).mul(0.5).sub(at).div(safe);
      const reach = min(far.x, min(far.y, far.z));
      const out = normalize(vec3(
        select(far.x.lessThanEqual(reach), sign(safe.x), float(0)),
        select(far.y.lessThanEqual(reach), sign(safe.y), float(0)),
        select(far.z.lessThanEqual(reach), sign(safe.z), float(0)),
      ));
      const met = at.add(way.mul(reach));
      // Out through the face, if it meets it squarely enough; else mirrored back in.
      const left = refract(way, out.negate(), bend);
      legs.push({ met, left, leaves: dot(left, left).greaterThan(0.25), reach });
      way = reflect(way, out);
      at = met;
    }
    let exit = { at, way, far: float(0) };
    for (const leg of legs.reverse()) {
      exit = {
        at: select(leg.leaves, leg.met, exit.at),
        way: select(leg.leaves, leg.left, exit.way),
        far: leg.reach.add(select(leg.leaves, float(0), exit.far)),
      };
    }
    return {
      at: modelWorldMatrix.mul(vec4(exit.at, 1)).xyz,
      way: normalize(modelWorldMatrix.mul(vec4(exit.way, 0)).xyz),
      far: exit.far,
    };
  };

  const [red, green, blue] = BENDS.map(through);
  const shown = vec3(seen(red.way, red.at).r, seen(green.way, green.at).g, seen(blue.way, blue.at).b);
  const dye = mix(vec3(1), o.stops[1], DYED);
  const inside = shown.mul(exp(green.far.mul(dye.oneMinus().mul(-2))));

  // The face itself: a mirror at a glance, and the key light's spark.
  const n = normalize(normalWorld);
  const bounce = reflect(along, n);
  const glance = float(1).sub(clamp(dot(n, along.negate()), 0, 1)).pow(5);
  const key = normalize(vec3(o.light.direction.x, o.light.direction.y, o.light.direction.z));
  const spark = dot(bounce, key).max(0).pow(SPARK_POWER).mul(SPARK);
  const colour = mix(inside, seen(bounce, positionWorld), mix(MIRRORED, 1, glance)).add(spark);
  return o.air ? o.air(colour) : colour;
}

export default {
  name: 'prisms',
  most: PLACES.length,
  weightless: true,
  chance: 0.4,
  build: (o) => {
    // What the scene shows along a direction: its sky and ground, and in front of them
    // whatever the all-round capture holds. The plain cube, drawn while that capture is
    // taken, shows the sky and ground alone.
    const beyond = (d, from) => (o.sky ? o.sky(d, null, from) : calmSky(o.shared, d));
    const material = new MeshBasicNodeMaterial();
    material.colorNode = glass(o, (d, from) => o.look({ d, from, room: beyond(d, from), passing: true }));
    const plain = new MeshBasicNodeMaterial();
    plain.colorNode = glass(o, beyond);

    const geometry = new BoxGeometry(1, 1, 1);
    const object = new Group();
    const cubes = PLACES.map(() => {
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      object.add(mesh);
      return { mesh, unread: o.reader(mesh, plain), shown: 0 };
    });
    const axes = PLACES.map(({ axis }) => new Vector3(...axis).normalize());
    const turn = new Quaternion();
    let count = 0;
    let clock = 0;
    let bob = 0;

    return {
      object,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), PLACES.length);
      },
      leaving: () => cubes.some((cube) => cube.shown > 0),
      frame({ dt }) {
        const step = Math.max(dt, 0);
        clock += step;
        bob += ((o.signals.bass?.value ?? 0) - bob) * Math.min(step * 3, 1);
        cubes.forEach((cube, i) => {
          const place = PLACES[i];
          const want = i < count ? 1 : 0;
          cube.shown += (want - cube.shown) * Math.min(step * GROWS, 1);
          if (Math.abs(want - cube.shown) < 1e-3) cube.shown = want;
          cube.mesh.visible = cube.shown > 0;
          if (!cube.mesh.visible) return;
          const round = (clock / place.round) * Math.PI * 2 + i * 1.9;
          cube.mesh.position.set(
            place.at[0] + Math.cos(round) * place.wander[0],
            place.at[1] + Math.sin(round * 2) * place.wander[1] + bob * BOBS * place.size,
            place.at[2] + Math.sin(round) * place.wander[2],
          );
          cube.mesh.quaternion.copy(turn.setFromAxisAngle(axes[i], (clock / place.period) * Math.PI * 2 + i * 1.3));
          // Eased, so it settles into its size.
          cube.mesh.scale.setScalar(Math.max(place.size * cube.shown * cube.shown * (3 - 2 * cube.shown), 1e-4));
        });
      },
      dispose() {
        for (const cube of cubes) cube.unread();
        geometry.dispose();
        material.dispose();
        plain.dispose();
      },
    };
  },
};
