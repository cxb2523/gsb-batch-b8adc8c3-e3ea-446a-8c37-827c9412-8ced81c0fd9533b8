// What is behind the ridge. A backdrop entry (see src/looks/backdrop) can paint a picture
// for the whole screen, put things of its own in the scene, or both. The picture is drawn
// once a frame into a texture; the ground behind the scene, the ridge's curtains and the
// fade of its lines all read that texture at their own pixel, so the ridge hides itself
// over any picture just as it does over a flat colour.
//
// A scene (see src/looks/scene) is made through the same door: it is a backdrop with a
// place of its own in it, and it may take a backdrop as its sky.
//
// A scene's sky is a dome. Its picture is laid round the world by direction rather than
// across the screen: straight ahead, level, is the middle of the picture, and the picture's
// middle row is the horizon all the way round. So the sky stands still in the world as the
// camera turns, and can be looked up along any direction, not only those the screen shows.
// The picture is as a level camera looking straight at the ridge would see it (through the
// lens `DOME_LENS`), carried on round and overhead at the same scale. Besides the picture
// for the screen, the same sky is built once more on a dome of its own, which the
// surroundings draw for whatever mirrors the sky (see scene/surroundings.js).
import { BoxGeometry, DoubleSide, Group, Mesh, NodeMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector2 } from 'three/webgpu';
import { asin, atan, cameraProjectionMatrix, cameraViewMatrix, normalize, positionGeometry, rtt, screenUV, uniform, uv, varying, vec2, vec4 } from 'three/tsl';
import { DOME_LENS, DOME_ZOOM } from '../looks/lib/backdrop-kit.js';
import { rayThrough } from '../looks/lib/camera.js';
import { randomFrom } from '../looks/lib/random.js';


// `more` is handed on to every build as it is: the services a scene works with.
export function createBackdrop({ scene, shared, resolution, pixelRatio, renderer, more = {} }) {
  // The backdrop that is up: what make() gave, once put() has taken it.
  let on = null;
  // The ground is painted by a sheet of its own that fills the screen behind everything
  // else, wherever the camera stands, so that it belongs to its backdrop and can be made
  // ready with it.
  const sheet = new PlaneGeometry(2, 2);
  // A dome is a box round the eye, drawn as if its walls were infinitely far away.
  const box = new BoxGeometry(2, 2, 2);
  // Where on a dome's picture the direction `ray` lands.
  const onDome = (ray) => vec2(
    atan(ray.x, ray.z.negate()).mul(DOME_ZOOM).div(resolution.x.div(resolution.y)).add(0.5),
    asin(ray.y.clamp(-1, 1)).mul(DOME_ZOOM).add(0.5),
  );
  // The dome's camera: level, looking straight at the ridge, from where `camera` stands.
  const domeCamera = new PerspectiveCamera(DOME_LENS, 1);
  const level = (camera) => {
    domeCamera.position.copy(camera.position);
    domeCamera.aspect = camera.aspect;
    domeCamera.updateMatrixWorld();
    return domeCamera;
  };

  // Makes `entry`'s backdrop without putting it up. Gives back the ground, a colour node
  // for what is behind a pixel, the veil, if the backdrop has one: what it would paint the
  // ridge's curtains with, and whether the backdrop is `solid`: hidden outright by the
  // ridge, whose lines then fade into the veil rather than into the picture. `behindRidge`
  // is what the ridge takes as behind it: the ground, or what the backdrop makes of the
  // ground for it, such as the picture without something the ridge hides. `pictured`
  // says whether there is a picture at all, for a line style that would show the
  // surroundings in itself. `group` holds everything the backdrop draws, so it can be
  // compiled before it is seen; the whole goes to put(), or is disposed of.
  //
  // For a scene, `sky` is the backdrop make() made for it to stand under, or null. The
  // scene's build is handed the sky's `{ ground, groundAt, pictured, dome }`, `dome` being the
  // scene that holds the sky's dome (or null), and where it paints
  // no picture of its own the sky's is what is behind everything. A scene also gives back
  // `ridge`, what it hands the ridge's line style (or null), its entry's `rules`, and
  // `finish`, a step for the finished picture (or null): a place for a scene to change the
  // whole frame once it is drawn. Nothing draws with `finish` yet, so a scene that gives
  // one has it ignored. `behind` is the sheet that paints the ground.
  //
  // `pinned` says the backdrop is a scene's sky, a dome: its build is handed the picture
  // point `uv` where the pixel's ray lands on the dome, and is told so, to keep its horizon
  // on the picture's middle row rather than where it suits the screen. Its `frame` is given
  // the dome's own level camera in place of the scene's. What make() gives back then has
  // `dome`, a scene of its own holding the sky built once more on a dome, for the
  // surroundings to draw.
  //
  // Every build is handed `ray`, the direction in the world its picture point is seen
  // along; `atScale(node, scale)`, the colour `node` drawn at `scale` of the screen's
  // resolution and read back smoothly, for soft parts of a picture that need not be worked
  // out at every pixel; and `random()`, a number from 0 to 1, which gives a sky's two builds
  // the same run of numbers, so that what happens by chance in one happens in the other.
  function make(entry, sky = null, { pinned = false } = {}) {
    const seed = Math.floor(Math.random() * 2 ** 32);
    // The textures `atScale` drew into.
    const soft = [];
    // The renderer is handed on for a backdrop that renders a three.js scene into its picture.
    const common = {
      ...shared, pixelRatio, renderer, more, pinned,
      sky: sky && { ground: sky.ground, groundAt: sky.groundAt, pictured: sky.pictured, dome: sky.dome?.scene ?? null },
    };
    const through = rayThrough(uv(), shared.camera);
    // A dome is seen through whatever lens is on it, so a picture of one is finer or
    // coarser than the screen it is drawn on. What a sky sizes in pixels it sizes for the
    // screen that would show the dome as finely as its picture does: `fine(size, high,
    // camera)` sets `size` to that screen's, for a picture `high` pixels tall through `camera`.
    const fine = (size, high, camera) => {
      // Pixels to a radian at the middle of the picture, over the dome's own.
      const tall = (high / 2) * camera.projectionMatrix.elements[5] / DOME_ZOOM;
      size.value.set((tall * resolution.value.x) / resolution.value.y, tall);
    };
    const sized = pinned ? uniform(new Vector2().copy(resolution.value)) : null;
    const context = {
      ...common, resolution: sized ?? resolution, ray: through, uv: pinned ? onDome(through) : uv(), random: randomFrom(seed),
      atScale: (node, scale) => {
        const drawn = rtt(node, null, null, { resolutionScale: scale });
        soft.push(drawn);
        return drawn.sample(uv());
      },
    };
    const made = entry.build ? entry.build(context) : {};
    const colour = made.colour ?? entry.colour?.(context);
    // The dome: the same sky, built to be seen along the direction of each of its points.
    let dome = null;
    if (pinned && colour) {
      const along = normalize(varying(positionGeometry));
      // The dome is drawn into pictures of other sizes than the screen, through other
      // lenses: its fineness is set as each is begun.
      const fineness = uniform(new Vector2().copy(resolution.value));
      const direct = { ...common, resolution: fineness, ray: along, uv: onDome(along), random: randomFrom(seed), atScale: (node) => node };
      const again = entry.build ? entry.build(direct) : {};
      const shell = new NodeMaterial();
      shell.side = DoubleSide;
      shell.depthTest = false;
      shell.depthWrite = false;
      shell.fog = false;
      shell.lights = false;
      // Turned with the camera but never moved by it, and kept clear of the camera's clip
      // planes, wherever those are.
      const seen = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(positionGeometry, 0)).xyz, 1));
      shell.vertexNode = vec4(seen.xy, seen.w.mul(0.5), seen.w);
      shell.colorNode = again.colour ?? entry.colour(direct);
      const walls = new Mesh(box, shell);
      walls.frustumCulled = false;
      const scene = new Scene();
      scene.add(walls);
      scene.onBeforeRender = (_renderer, _scene, camera, target) => fine(fineness, target?.height ?? resolution.value.y, camera);
      dome = {
        scene,
        frame: again.frame ?? null,
        dispose() {
          again.dispose?.();
          shell.dispose();
        },
      };
    }
    // A scene that paints no picture of its own stands on its sky's ground.
    const under = !colour && sky;
    let ground = under ? sky.ground : shared.background;
    // The texture the picture is drawn into, if there is a picture.
    let picture = null;
    if (colour) {
      // The picture's own coordinates run from the bottom left corner, as a texture's do;
      // the screen's run from the top left.
      picture = rtt(colour, null, null, { depthBuffer: false });
      ground = picture.sample(vec2(screenUV.x, screenUV.y.oneMinus())).rgb;
    }
    if (entry.props) Object.assign(made, entry.props({ ...context, ground }));
    const group = new Group();
    // The sheet that paints the ground, and its material if it is this backdrop's own.
    let behind = sky?.behind ?? null;
    let material = null;
    let unlisted = null;
    if (under) {
      group.add(sky.group);
    } else {
      material = new NodeMaterial();
      material.side = DoubleSide;
      material.depthTest = false;
      material.depthWrite = false;
      material.fog = false;
      material.lights = false;
      material.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
      material.colorNode = ground;
      behind = new Mesh(sheet, material);
      behind.frustumCulled = false;
      // Drawn before anything else in the scene.
      behind.renderOrder = -1;
      group.add(behind);
      // Fixed to the screen, it has no place in a picture of the scene taken another way.
      unlisted = more.surroundings?.leaveOut(behind) ?? null;
      // A sky under a picture of the scene's own keeps its things, not its ground.
      if (sky) {
        sky.behind.visible = false;
        group.add(sky.group);
      }
    }
    if (made.object) group.add(made.object);
    // `groundAt(uv)` is the ground at any screen point, 0 to 1 from the top left, for a
    // filter that wants to tell the ridge from what is behind it.
    const groundAt = under ? sky.groundAt : (at) => (picture ? picture.sample(vec2(at.x, at.y.oneMinus())).rgb : shared.background);
    // What a sky makes of its ground for the ridge it makes by the screen, which is not
    // where its picture is on a dome: there the ridge has the ground as it is.
    const own = pinned ? null : made.behindRidge ?? entry.behindRidge;
    const behindRidge = own ? own(ground) : under ? sky.behindRidge : ground;
    return {
      group, ground, behindRidge, groundAt,
      // Over a picture of its own, the sky's is hidden, and so is what it would paint.
      veil: made.veil ?? entry.veil ?? (under ? sky.veil : null) ?? null,
      solid: !!(made.solid ?? entry.solid ?? (under ? sky.solid : false)),
      pictured: under ? sky.pictured : !!picture,
      dome: under ? sky.dome : dome,
      ridge: made.ridge ?? null,
      rules: entry.rules ?? null,
      finish: made.finish ?? null,
      behind,
      frame: (tick) => {
        sky?.frame(tick);
        // A sky is painted as the dome's own camera sees it, whatever the scene's does.
        if (sized) fine(sized, resolution.value.y, tick.camera);
        const told = pinned ? { ...tick, camera: level(tick.camera) } : tick;
        made.frame?.(told);
        dome?.frame?.(told);
      },
      dispose() {
        made.dispose?.();
        dome?.dispose();
        for (const drawn of soft) drawn.dispose();
        // The texture, and the material that drew into it.
        picture?.dispose();
        material?.dispose();
        unlisted?.();
        sky?.dispose();
      },
    };
  }

  // Puts up a backdrop that make() made, in place of the one that was up, and gives it back.
  function put(made) {
    const old = on;
    on = made;
    scene.add(made.group);
    if (old) {
      scene.remove(old.group);
      old.dispose();
    }
    return made;
  }

  // `tick` is the frame's `{ seconds, dt, camera, ... }`.
  function frame(tick) {
    on?.frame(tick);
  }

  return { make, put, frame };
}
