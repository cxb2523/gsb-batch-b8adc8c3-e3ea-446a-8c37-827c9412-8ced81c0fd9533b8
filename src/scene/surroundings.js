// What shiny things see of the world round them. Two pictures of the scene, each drawn
// only while something reads it:
//
// - an all-round capture, the scene drawn in all six directions from one place, for
//   anything that mirrors its surroundings in every direction (`reflect`);
// - a level mirror, the scene drawn from under a level surface, for flat shiny ground and
//   whatever lies level on it (`mirror`). three's own `reflector()` hides only the one mesh
//   that reads it and serves no other, so the mirror is drawn here, for every reader at once.
//
// The level mirror is as the camera sees it and is drawn every frame. The all-round
// capture is mostly seen in small bent things, and is taken a set number of times a second
// at most, all six directions at one moment so that no join shows between them: more
// often while something that reads it is large on the screen, and not at all while
// nothing that reads it is on the screen.
//
// And two of the sky alone, where the scene stands under a dome (see scene/backdrop.js),
// which is infinitely far away and so looks the same from anywhere: the dome drawn all
// round, for whatever mirrors the sky along a direction (`sky`), and drawn from under the
// level surface, for the sky a level mirror shows (`skyBelow`). The dome is in neither of
// the scene's pictures; their readers show the sky wherever those hold nothing. The sky
// all round drifts slowly and is drawn a few times a second.
//
// Whenever what the pictures would show is of another making (another scene, sky, place,
// set of readers or of things in the scene), every picture is drawn at once, so that no
// reader ever shows a picture left from something else.
//
// A material cannot read a picture while that picture is being drawn into, so each mesh
// that reads one is registered with a second, plain material it is drawn with while either
// is taken (`reader`). Things fixed to the screen, such as the sheet that paints a
// backdrop's picture, would show the front view in every direction, and are left out
// (`leaveOut`). Where a picture holds nothing, its alpha is left at the 0 it was cleared to,
// and the reader shows its own `room` there instead.
import { Color, CubeCamera, CubeRenderTarget, HalfFloatType, LinearMipmapLinearFilter, PerspectiveCamera, Plane, RenderTarget, Vector2, Vector3, Vector4, WebGPUCoordinateSystem } from 'three/webgpu';
import { cameraPosition, cameraViewMatrix, cubeTexture, dot, float, max, mix, normalize, positionWorld, reflect as bounceOff, screenUV, smoothstep, sqrt, texture, uniform, vec2, vec4 } from 'three/tsl';

// The all-round capture: its size in pixels a side, its clip planes, and how far off what
// it shows is taken to be. A reflection is looked up where its ray meets a ball of that
// radius round the place the capture was taken from, so nearby things sit about right.
const CUBE_SIZE = 256;
const CUBE_NEAR = 0.2;
const CUBE_FAR = 200;
const CUBE_ROOM = 9;
// The most times a second the capture is taken: while everything that shows it is small
// on the screen, where a picture a frame old cannot be told from a new one, and while
// something that shows it is `CLOSE` or more of the screen's height across, where the
// ridge can be watched moving in it.
const CUBE_RATE = 30;
const CUBE_RATE_CLOSE = 120;
const CLOSE = 0.3;
// How far outside the screen's edge a thing's middle may be, in its own radii, and the
// thing still be taken to be on the screen.
const EDGE = 2;
// Where the capture is taken from until it is placed.
const CUBE_AT = [0, 2.5, 0];
// The level mirror is drawn at this share of the picture's resolution.
const MIRROR_SCALE = 0.5;
// How far a tilt of the surface moves what the mirror shows, in screens.
const BEND = 0.12;
// What the mirror leaves out lies at most this far above its level: the level surface
// itself, which would otherwise flicker against its own clip.
const MIRROR_LIFT = 0.02;
// Where the mirror shows: on surfaces facing up, fading out between these values of the
// surface normal's upward part.
const LEVEL_FROM = 0.92;
const LEVEL_TO = 0.985;
// The sky drawn all round: its size in pixels a side, and the most times a second it is
// drawn (a sky drifts slowly, and what reads this is bent metal and far haze). And the sky
// drawn from under the level surface, at this share of the picture's resolution.
const SKY_SIZE = 256;
const SKY_RATE = 15;
const SKY_BELOW_SCALE = 0.5;
// How much sooner than its time a picture may be taken, as a share of the time between two:
// frames do not come exactly evenly, and one that comes a touch early must not wait for
// the next.
const EARLY = 0.125;
// The material slots a reader's picture may be read from.
const NODE_SLOTS = ['colorNode', 'emissiveNode', 'opacityNode', 'outputNode', 'fragmentNode', 'normalNode', 'positionNode', 'vertexNode'];

// Which of the textures in `targets` (each to its name) the material's nodes read,
// walking each node once.
function reaches(material, targets) {
  const seen = new Set();
  const found = new Set();
  const walk = (node) => {
    if (!node || seen.has(node) || !node.isNode) return;
    seen.add(node);
    if (node.isTextureNode && targets.has(node.value)) found.add(targets.get(node.value));
    for (const child of node.getChildren()) walk(child);
  };
  for (const slot of NODE_SLOTS) walk(material[slot]);
  return found;
}

// The timing of a picture taken at most `rate` times a second, by a clock in seconds:
// `due(now)` says whether it is time for one, and `took(now)` that one was taken. The
// times it gives keep to an even beat from the first picture on, whatever frame each
// lands on, so a screen of 60 frames a second takes a picture of rate 30 on every second
// frame and one of 120 on every fourth. `pace(rate)` changes the rate from the next
// picture on, and `restart()` forgets the beat: a picture is due.
export function createCadence(rate) {
  let gap = 1 / rate;
  // When the last picture was due, and the gap it is followed by.
  let last = -Infinity;
  return {
    due: (now) => now >= last + gap * (1 - EARLY),
    took(now) {
      // A picture more than a whole gap late starts the beat again from itself.
      last = now - (last + gap) < gap ? last + gap : now;
    },
    pace(to) {
      gap = 1 / to;
    },
    restart() {
      last = -Infinity;
    },
  };
}

// How much of the screen's height a ball of `radius` round the world point `at` covers
// as `camera` sees it; 0 if it is behind the camera or off the screen's edge.
const inView = new Vector3();
export function shareOfScreen(at, radius, camera) {
  if (!(radius > 0)) return 0;
  inView.copy(at).applyMatrix4(camera.matrixWorldInverse);
  const depth = -inView.z;
  if (depth < -radius) return 0;
  // The eye is in the ball, or all but.
  if (depth <= radius) return 1;
  const e = camera.projectionMatrix.elements;
  const reach = radius * EDGE;
  if (Math.abs(inView.x) - reach > depth / Math.abs(e[0]) || Math.abs(inView.y) - reach > depth / Math.abs(e[5])) return 0;
  return (radius * Math.abs(e[5])) / depth;
}

// The most of the screen's height that `mesh` covers as `camera` sees it, or any one of
// its copies where it is drawn as copies; 0 if it is hidden, shrunk to nothing or out of
// sight. The mesh is taken to be where its matrix, or its copies' matrices, put its
// geometry: one that its shader moves elsewhere would be measured in the wrong place.
const middle = new Vector3();
export function seenSize(mesh, camera) {
  for (let object = mesh; object; object = object.parent) if (!object.visible) return 0;
  const { geometry } = mesh;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const round = geometry.boundingSphere;
  const w = mesh.matrixWorld.elements;
  const grown = Math.hypot(w[0], w[1], w[2]);
  if (!mesh.isInstancedMesh) return shareOfScreen(middle.copy(round.center).applyMatrix4(mesh.matrixWorld), round.radius * grown, camera);
  const m = mesh.instanceMatrix.array;
  let most = 0;
  for (let i = 0; i < mesh.count; i++) {
    const o = i * 16;
    const size = Math.hypot(m[o], m[o + 1], m[o + 2]);
    if (size === 0) continue;
    // The copy's own middle: the geometry's, carried by the copy's matrix.
    const c = round.center;
    middle.set(
      m[o] * c.x + m[o + 4] * c.y + m[o + 8] * c.z + m[o + 12],
      m[o + 1] * c.x + m[o + 5] * c.y + m[o + 9] * c.z + m[o + 13],
      m[o + 2] * c.x + m[o + 6] * c.y + m[o + 10] * c.z + m[o + 14],
    ).applyMatrix4(mesh.matrixWorld);
    most = Math.max(most, shareOfScreen(middle, round.radius * size * grown, camera));
  }
  return most;
}

// `clock()` gives the time in seconds, for the pictures that are not taken every frame.
export function createSurroundings({ renderer, scene, clock = () => performance.now() / 1000 }) {
  // Each registered reader: `{ mesh, plain, reads, traced }`, `reads` naming which pictures
  // it reads: the scene's `cube` and `mirror`, the `sky` all round and the `skyBelow`;
  // `traced` is false where that could not be found out and it is taken to read them all.
  const readers = new Set();
  const left = new Set();
  const centre = uniform(new Vector3(...CUBE_AT));
  let level = 0;
  let cube = null;
  let mirrorTarget = null;
  let mirrorCamera = null;
  // The dome that is placed, a scene of its own holding nothing else, and its two pictures.
  let dome = null;
  // 1 while a dome is placed.
  const domed = uniform(0);
  let skyCube = null;
  let skyMirror = null;
  let drew = false;
  // When the all-round capture and the sky all round are next due.
  const cubePace = createCadence(CUBE_RATE);
  const skyPace = createCadence(SKY_RATE);
  // Whether the sky, being due, has stood back for a frame to let the capture be taken.
  let skyWaited = false;
  // What the pictures last drawn were of: see `making`.
  let made = null;
  // Whether either picture holds memory on the graphics device.
  let held = false;

  const cubeOn = () => {
    if (!cube) {
      const target = new CubeRenderTarget(CUBE_SIZE, { type: HalfFloatType });
      cube = { target, camera: new CubeCamera(CUBE_NEAR, CUBE_FAR, target) };
    }
    return cube;
  };
  const mirrorOn = () => {
    if (!mirrorTarget) mirrorTarget = new RenderTarget(1, 1, { type: HalfFloatType });
    mirrorCamera ??= new PerspectiveCamera();
    return mirrorTarget;
  };
  const skyCubeOn = () => {
    if (!skyCube) {
      // Smaller copies of the cube (mipmaps) are read where a bent mirror sweeps across
      // much of the sky within a pixel, so that the sky's detail blurs instead of glittering.
      const target = new CubeRenderTarget(SKY_SIZE, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
      skyCube = { target, camera: new CubeCamera(CUBE_NEAR, CUBE_FAR, target) };
    }
    return skyCube;
  };
  const skyMirrorOn = () => {
    if (!skyMirror) skyMirror = new RenderTarget(1, 1, { type: HalfFloatType });
    mirrorCamera ??= new PerspectiveCamera();
    return skyMirror;
  };
  // Where this pixel reads a picture drawn from under the level surface, bent a little by
  // how the normal `n` leans. Such a picture is drawn turned left for right, as a mirror
  // shows it.
  const below = (n) => {
    const lean = cameraViewMatrix.mul(vec4(n.x, 0, n.z, 0)).xy;
    return vec2(screenUV.x.oneMinus(), screenUV.y).add(vec2(lean.x.negate(), lean.y).mul(BEND));
  };

  // What the world shows along the bounce of the eye's ray off the normal `n` at the world
  // point `from` (by default, the pixel's own), as the all-round capture has it; `room`
  // where the capture holds nothing that way.
  function reflect({ n, from = positionWorld, room }) {
    const eye = normalize(cameraPosition.sub(from));
    return look({ d: bounceOff(eye.negate(), n), from, room });
  }

  // What the world shows along the direction `d` from the world point `from` (by default,
  // the pixel's own), as the all-round capture has it; `room` where the capture holds
  // nothing that way. For whatever bends the eye's ray some other way than a mirror does.
  // With `passing`, a ray from outside the ball the capture is laid on shows the capture
  // only if it passes through the ball, and `room` if it misses: for things that stand
  // well away from the capture's place.
  function look({ d, from = positionWorld, room, passing = false }) {
    const { target } = cubeOn();
    // Where the ray leaving `from` meets the ball round the capture's place.
    const off = from.sub(centre);
    const b = dot(off, d);
    const inside = b.mul(b).sub(dot(off, off).sub(CUBE_ROOM ** 2));
    const reach = b.negate().add(sqrt(max(inside, 0)));
    const shot = cubeTexture(target.texture, off.add(d.mul(reach)));
    const held = passing ? shot.a.mul(smoothstep(0, 4, inside)).mul(smoothstep(0, 0.5, reach)) : shot.a;
    return mix(room, shot.rgb, held);
  }

  // What a level surface at the mirror's height shows at this pixel, bent a little by how
  // the normal `n` leans; `room` where the mirror holds nothing, or the surface does not
  // face up. `strength`, 0 to 1, is how much of what the mirror holds the surface shows:
  // less than all of it for a surface with a colour of its own.
  function mirror({ n, room, strength = 1 }) {
    const shot = texture(mirrorOn().texture, below(n));
    return mix(room, shot.rgb, shot.a.mul(smoothstep(LEVEL_FROM, LEVEL_TO, n.y)).mul(strength));
  }

  // What the dome shows along the direction `d`, from anywhere.
  // With `blur`, read from that many sizes down the cube's smaller copies: the sky's
  // colour thereabouts, without what is in it.
  const sky = (d, blur = null) => (blur === null ? cubeTexture(skyCubeOn().target.texture, d) : cubeTexture(skyCubeOn().target.texture, d, float(blur))).rgb;
  // `under`, something read from the dome's sky, or `otherwise` while no dome is placed:
  // for what is built under one sky and kept under the next, which may be the other kind.
  const skyOr = (under, otherwise) => mix(otherwise, under, domed);

  // The sky a level surface at the mirror's height shows at this pixel, bent a little by
  // how the normal `n` leans.
  const skyBelow = ({ n }) => texture(skyMirrorOn().texture, below(n)).rgb;

  // Registers `mesh`, which reads either picture, with the material it is drawn with while
  // one is taken; without one (`plain` null) it is left out of both pictures. Gives back a
  // function that takes it off the list. How often the all-round capture is taken goes by
  // where its readers are on the screen and how large (`seenSize`), so a mesh that reads
  // it has to be placed by its matrix, or its copies' matrices, and not by its shader.
  function reader(mesh, plain) {
    const pictures = new Map();
    if (cube) pictures.set(cube.target.texture, 'cube');
    if (mirrorTarget) pictures.set(mirrorTarget.texture, 'mirror');
    // One that reads the sky's pictures alone is no reader of the scene's.
    if (skyCube) pictures.set(skyCube.target.texture, 'sky');
    if (skyMirror) pictures.set(skyMirror.texture, 'skyBelow');
    const found = reaches(mesh.material, pictures);
    // A material whose reading could not be traced is taken to read them all. The walk
    // does not see inside a function node, so a material that reads one picture there and
    // another in plain sight would be taken to read only the one in sight.
    const reads = found.size ? found : new Set(['cube', 'mirror', 'sky', 'skyBelow']);
    const entry = { mesh, plain, reads, traced: found.size > 0 };
    readers.add(entry);
    return () => readers.delete(entry);
  }

  // `object` is never drawn in either picture. Gives back a function that undoes it.
  function leaveOut(object) {
    left.add(object);
    return () => left.delete(object);
  }

  // Where the all-round capture is taken from, the height of the level mirror, and the
  // dome the scene stands under: a scene of its own that holds only the dome, or null.
  function place({ centre: at, level: height, dome: over }) {
    if (at) centre.value.set(...at);
    if (height !== undefined) level = height;
    if (over !== undefined && over !== dome) {
      dome = over;
      domed.value = dome ? 1 : 0;
    }
  }

  // Lets go of the dome `over`, if it is the one placed: it is about to be disposed of.
  function unplace(over) {
    if (over && over === dome) {
      dome = null;
      domed.value = 0;
    }
  }

  // What place() was last told, to hand back to it.
  const placed = () => ({ centre: centre.value.toArray(), level, dome });

  const inScene = (object) => {
    let top = object;
    while (top.parent) top = top.parent;
    return top === scene;
  };

  // The mirror's camera: `camera` seen in the level surface, its near plane laid along
  // that surface so nothing below it is drawn (after Lengyel's oblique near plane, as
  // three's ReflectorNode does it).
  const plane = new Plane();
  const clip = new Vector4();
  const q = new Vector4();
  const up = new Vector3();
  const ahead = new Vector3();
  const size = new Vector2();
  function aim(camera) {
    const view = mirrorCamera;
    view.coordinateSystem = camera.coordinateSystem;
    view.position.copy(camera.position);
    view.position.y = 2 * level - camera.position.y;
    camera.getWorldDirection(ahead);
    ahead.y = -ahead.y;
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    up.y = -up.y;
    view.up.copy(up);
    // `lookAt` turns the camera from where its world matrix last put it.
    view.updateMatrixWorld();
    view.lookAt(ahead.add(view.position));
    view.near = camera.near;
    view.far = camera.far;
    view.updateMatrixWorld();
    const projection = view.projectionMatrix;
    projection.copy(camera.projectionMatrix);
    projection.elements[8] *= -1;
    projection.elements[12] *= -1;
    plane.normal.set(0, 1, 0);
    plane.constant = -(level + MIRROR_LIFT);
    plane.applyMatrix4(view.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = projection.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(1 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = renderer.coordinateSystem === WebGPUCoordinateSystem ? clip.z : clip.z + 1;
    e[14] = clip.w;
    view.projectionMatrixInverse.copy(projection).invert();
  }

  // What the pictures drawn now would be of: the dome, the place, the readers in the scene
  // and the things at the top of the scene that are to be seen. A look being rehearsed
  // (see stage.js) is drawn with its own things in place of those that are on, and shows
  // here as another making.
  function making(live) {
    const of = [dome, level, centre.value.x, centre.value.y, centre.value.z];
    for (const r of live) of.push(r);
    of.push(null);
    for (const child of scene.children) if (child.visible) of.push(child);
    return of;
  }
  const same = (a, b) => !!a && !!b && a.length === b.length && a.every((part, i) => part === b[i]);

  // Draws whichever picture a reader in the scene reads and is due, for `camera` as this
  // frame sees from: each reader drawn with its plain material, and what is left out hidden.
  function frame(camera) {
    drew = false;
    // With nothing left that reads them, the pictures' memory is given back; they are
    // made again when next drawn.
    if (readers.size === 0 && held) {
      cube?.target.dispose();
      mirrorTarget?.dispose();
      skyCube?.target.dispose();
      skyMirror?.dispose();
      held = false;
      made = null;
    }
    const live = [...readers].filter((r) => inScene(r.mesh));
    const wantCube = !!cube && live.some((r) => r.reads.has('cube'));
    const wantMirror = !!mirrorTarget && live.some((r) => r.reads.has('mirror'));
    // The sky all round is drawn for anything in the scene that may read it, as a thing
    // far off reads it without being a reader; the sky from below only for what reads it.
    const wantSky = !!dome && live.length > 0 && !!skyCube;
    const wantBelow = !!dome && !!skyMirror && live.some((r) => r.reads.has('skyBelow'));
    if (!wantCube && !wantMirror && !wantSky && !wantBelow) {
      made = null;
      return;
    }
    // Of another making than the last, every picture is drawn now, whether or not any
    // reader can be seen yet: a look made ahead compiles what its pictures draw this way.
    const now = clock();
    const of = making(live);
    const fresh = !same(of, made);
    made = of;
    if (fresh) {
      cubePace.restart();
      skyPace.restart();
      skyWaited = false;
    }
    // The capture is taken as often as the largest thing that shows it on the screen
    // calls for, and not while nothing on the screen shows it.
    let seen = 0;
    // What a reader reads in ways that could not be traced, it may read anywhere on the
    // screen: for such a one the capture is kept as new as for a large thing.
    if (wantCube && !fresh) for (const r of live) if (r.reads.has('cube')) seen = Math.max(seen, r.traced ? seenSize(r.mesh, camera) : 1);
    cubePace.pace(seen >= CLOSE ? CUBE_RATE_CLOSE : CUBE_RATE);
    const takeCube = wantCube && (fresh || (seen > 0 && cubePace.due(now)));
    // The two are kept to different frames where they can be, to even the work out: the
    // sky stands back for one frame when the capture is taken in the frame it is due.
    let takeSky = wantSky && skyPace.due(now);
    if (takeSky && takeCube && !fresh && !skyWaited) {
      takeSky = false;
      skyWaited = true;
    }
    if (!takeCube && !takeSky && !wantMirror && !wantBelow) return;
    const worn = live.filter((r) => r.plain).map((r) => [r.mesh, r.mesh.material]);
    for (const r of live) if (r.plain) r.mesh.material = r.plain;
    const shown = [...new Set([...left, ...live.filter((r) => !r.plain).map((r) => r.mesh)])].filter((object) => object.visible);
    for (const object of shown) object.visible = false;
    const background = scene.background;
    const target = renderer.getRenderTarget();
    const clear = { colour: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear, mrt: renderer.getMRT() };
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.setMRT(null);
    try {
      if (takeSky) {
        skyCube.camera.update(renderer, dome);
        skyPace.took(now);
        skyWaited = false;
      }
      if (takeCube) {
        cube.camera.position.copy(centre.value);
        cube.camera.updateMatrixWorld();
        cube.camera.update(renderer, scene);
        cubePace.took(now);
      }
      // From below the level there is nothing to mirror.
      const above = camera.position.y > level;
      const underneath = [wantMirror && [mirrorTarget, scene, MIRROR_SCALE], wantBelow && [skyMirror, dome, SKY_BELOW_SCALE]].filter(Boolean);
      if (underneath.length) {
        renderer.getDrawingBufferSize(size);
        if (above) aim(camera);
      }
      for (const [picture, drawn, scale] of underneath) {
        picture.setSize(Math.max(1, Math.round(size.x * scale)), Math.max(1, Math.round(size.y * scale)));
        renderer.setRenderTarget(picture);
        if (above) renderer.render(drawn, mirrorCamera);
        else renderer.clear();
      }
      drew = true;
      held = true;
    } finally {
      renderer.setRenderTarget(target);
      renderer.setMRT(clear.mrt);
      renderer.setClearColor(clear.colour, clear.alpha);
      renderer.autoClear = clear.auto;
      scene.background = background;
      for (const object of shown) object.visible = true;
      for (const [mesh, material] of worn) mesh.material = material;
    }
  }

  // Gives back the pictures' memory and forgets every reader and everything left out,
  // leaving the service as it was made.
  function dispose() {
    cube?.target.dispose();
    mirrorTarget?.dispose();
    skyCube?.target.dispose();
    skyMirror?.dispose();
    cube = null;
    mirrorTarget = null;
    mirrorCamera = null;
    dome = null;
    domed.value = 0;
    skyCube = null;
    skyMirror = null;
    readers.clear();
    left.clear();
    centre.value.set(...CUBE_AT);
    level = 0;
    drew = false;
    held = false;
    made = null;
    cubePace.restart();
    skyPace.restart();
    skyWaited = false;
  }

  return { reflect, look, mirror, sky, skyOr, skyBelow, reader, leaveOut, place, unplace, placed, frame, busy: () => drew, dispose };
}
