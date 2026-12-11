// The three.js stage: renderer, scene, camera and orbit controls on the ridge canvas.
// WebGPU where the browser has it, WebGL 2 otherwise.
//
// The camera has two lenses. The cover is seen through a very long one, which flattens
// the ridge into a drawing; everything else through the `fov` setting. Moving between
// them keeps the framing, so the ridge holds its size while its depth opens up.

import { Color, Group, HalfFloatType, NearestFilter, PerspectiveCamera, RTTNode, RenderPipeline, RenderTarget, Scene, UnsignedByteType, Vector2, Vector3, WebGPURenderer } from 'three/webgpu';
import { pass, rtt, screenUV, texture, uniform, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WIDTH } from './ridge-mesh.js';
import { forgetAll } from '../looks/lib/filter-feedback.js';
import { handOn, handedBy, inScene } from '../looks/lib/filter-ground.js';
import { TARGET_MARGIN, canvasSize, fitTo, fovFor, tallBy, distanceFor, driftPose, mixPose, posterWidth, poseToPosition, positionToPose, roamedPose, safeView } from './view-math.js';

const rad = (degrees) => (degrees * Math.PI) / 180;

// Two kinds of layout. The sleeve's front view is fitted to the poster and looks at the
// middle of the ridge's depth, at this height; the others look at a fixed point from closer
// in and lower down, each showing its own amount of the scene's height there. That point is
// OPEN_TARGET unless the layout names its own.
const SLEEVE_TARGET_Y = 0.75;
const SLEEVE_DEPTH = 23.7;
const OPEN_TARGET = [0, 2, -7];
// Straight in front and 40 degrees up, where the rows stack into the sleeve's square.
const FRONT = { azimuth: 0, polar: rad(50) };
// Where the front view may look down from, in degrees above level.
const MIN_TILT = 2;
const MAX_TILT = 85;
const COVER_FOV = 2;
// How much of the scene's height the camera may show at the target, closest and furthest.
const MIN_FRAMING = 5;
const MAX_FRAMING = 70;
// The camera's clip planes sit this far either side of the target.
const CLIP_REACH = 80;
// The nearest the camera's near plane ever is, in world units.
const NEAR = 0.5;
// How long the camera takes to reach a view it is sent to, in seconds.
const GLIDE_SECONDS = 0.35;
// How long the lens takes between the cover's and the setting's, and between one setting
// and another while the ridge is up, as when a look brings its own.
const LENS_SECONDS = 2.4;
const REFOCUS_SECONDS = 0.5;
// How long the camera takes to reach the front view of a layout just switched to, and how
// long the drift takes to reach its full sway, in seconds.
const REHOME_SECONDS = 0.5;
const DRIFT_EASE_SECONDS = 4;
// The most a move of the camera or its lens goes forward in one frame, in seconds. A look
// being built holds the page still for a while; the move waits with it and is then seen
// whole, where it would otherwise have ended unseen.
const MOST_MOVE_STEP = 1 / 30;
// How closely the camera keeps up with a ridge that leads it: the time it takes to close
// most of a gap, in seconds.
const LEAD_SECONDS = 0.25;
// The most a look is drawn ahead of time to have all it needs compiled.
const MOST_REHEARSALS = 4;

// A picture drawn into a texture (`rtt`) is drawn with a material of its own, handed the
// context of the material that first read it. That context carries the reader's own vertex
// stage (`position`, `clipSpace` and the functions that set them up), which the picture's
// material sets up again for itself before anything reads them, so they change nothing in
// its shader. They do cost: each time the picture's material is built, its context is
// walked node by node, a shared node once for every way it is reached, and the vertex stage
// of a reader such as the sea is a graph walked a hundred thousand times over. They are
// left out of the picture's context.
//
// This works round how three itself hands the context on: the shared context a picture's
// material is given carries the reader's vertex stage. It reaches into fields three keeps
// to itself (`_quadMesh` and its material's `contextNode`), as they are in three 0.187, so
// it is worth checking again on an upgrade. Should those fields be renamed it does nothing,
// rather than throw, and the cost comes back.
const READER_ONLY = ['setupNormal', 'setupPositionView', 'setupModelViewProjection', 'position', 'clipSpace'];
const rttSetup = RTTNode.prototype.setup;
RTTNode.prototype.setup = function setup(builder) {
  const result = rttSetup.call(this, builder);
  const shared = this._quadMesh?.material?.contextNode?.value;
  if (shared) for (const key of READER_ONLY) delete shared[key];
  return result;
};

// Starts the renderer on `canvas`; rejects if neither backend starts. `onLost(info)` is
// called if the graphics device or context is lost later, after which nothing draws.
export async function createStage(canvas, { forceWebGL = false, onLost } = {}) {
  const renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL });
  try {
    await renderer.init();
  } catch (error) {
    // Releasing a renderer that never started can itself fail; the first error is the one to report.
    try {
      Promise.resolve(renderer.dispose()).catch(() => {});
    } catch {}
    throw error;
  }
  const backend = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  // Both backends report a lost device or context through this hook.
  const reportLoss = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    reportLoss.call(renderer, info);
    if (onLost) onLost(info);
  };

  const scene = new Scene();
  scene.background = new Color();
  const camera = new PerspectiveCamera(COVER_FOV, 1, 1, 1000);
  // The front view's direction and the point it looks at follow the ridge's layout.
  let sleeve = true;
  // The layout's own orbit limits, spin and tilt, as text, to tell when they change.
  let rigNow = '';
  // Scene height an open layout's front view shows at its target.
  let openFraming = 12.7;
  // Whether the layout's shape fills the picture, taking the picture's proportions.
  let fits = false;
  // What the layout was last set to.
  let laid = null;
  let front = { ...FRONT };
  let centre = [0, SLEEVE_TARGET_Y, -SLEEVE_DEPTH / 2];
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...centre);
  controls.enableDamping = true;
  // Panning slides the point the camera looks at, no further from the front view's than a
  // link may put it.
  controls.cursor.set(...centre);
  controls.maxTargetRadius = TARGET_MARGIN;
  // Keeps the camera in front of and above the ridge.
  controls.minAzimuthAngle = FRONT.azimuth - rad(70);
  controls.maxAzimuthAngle = FRONT.azimuth + rad(70);
  controls.minPolarAngle = rad(20);
  controls.maxPolarAngle = rad(88);

  // Canvas size in device pixels, and the pixel ratio behind it, for shaders.
  const resolution = uniform(new Vector2(1, 1));
  const pixelRatio = uniform(1);
  // How much narrower and taller than it was drawn a shape that fills the picture is made,
  // for shaders: 1 and 1 but at a fixed size taller than the shape was drawn for.
  const fit = uniform(new Vector2(1, 1));

  // The share of the screen's own resolution the picture is drawn at, each way.
  let scale = 1;
  // A size the picture is drawn at whatever the page's size, as { width, height } in
  // pixels, or null to follow the page.
  let fixed = null;
  // Set by a resize, which wipes the canvas, until takeResized() reads it.
  let resized = false;

  // The backing store follows the CSS size, or the fixed size where one is set, which is
  // drawn whole and never scaled down; the stylesheet owns the CSS size either way.
  function sizeAt(share) {
    if (!fixed) return canvasSize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio, share);
    return { width: fixed.width, height: fixed.height, ratio: fixed.width / Math.max(canvas.clientWidth, 1) };
  }

  function resize() {
    const size = sizeAt(scale);
    renderer.setPixelRatio(1);
    renderer.setSize(size.width, size.height, false);
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    resolution.value.set(size.width, size.height);
    pixelRatio.value = size.ratio;
    resized = true;
  }

  // Whether the canvas has been resized, and so wiped, since this was last asked.
  function takeResized() {
    const was = resized;
    resized = false;
    return was;
  }

  // Draws at `share` of the full resolution from now on; the page stretches it to fit.
  function setScale(share) {
    if (share === scale) return;
    scale = share;
    resize();
  }

  // Draws at exactly `size` ({ width, height }), or with null back to the page's size, and
  // brings the camera to the front view for the new shape.
  function setFixedSize(size) {
    fixed = size ? { width: size.width, height: size.height } : null;
    const { wide, tall } = fitTo(fixed);
    fit.value.set(wide, tall);
    resize();
    // A layout that fills the picture has its target and framing from the picture's shape.
    if (laid) setLayout(laid);
    resetView();
  }

  new ResizeObserver(resize).observe(canvas);
  // A pixel-ratio query matches only one ratio, so it is renewed after each change.
  function watchRatio() {
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener(
      'change',
      () => {
        resize();
        watchRatio();
      },
      { once: true },
    );
  }
  watchRatio();
  resize();

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const target = () => controls.target.toArray();

  // The lens: `fov` is what the camera has now, on its way to the cover's or the setting's.
  let fov = COVER_FOV;
  let liveFov = 30;
  let flat = true;
  let lens = null;

  // A script places the camera each frame in place of the controls: `pose(seconds)` gives
  // where, `blend` eases into it from where the camera was, and `once` hands the camera
  // back to the controls when the blend is over.
  let script = null;
  // Whether the cover is showing, and whether the camera drifts when nothing else has it.
  let covering = true;
  let wander = false;
  let driftAt = 0;
  let dragging = false;
  let lastNow = performance.now();
  let lastUpdate = lastNow;
  // Where a ridge that travels has asked the camera to look, if it has, and how far the
  // camera is carried off its own place to do so.
  let leading = null;
  const lead = new Vector3();
  const wanted = new Vector3();

  // The front pose: on the sleeve, framed so a row is as wide on screen as the poster.
  function home() {
    // A shape that fills the picture grows with it; any other is stood back from.
    if (!sleeve) return { ...front, framing: openFraming * (fits ? fit.value.y : tallBy(fixed)) };
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    return { ...front, framing: (WIDTH * height) / posterWidth(width, height) };
  }

  const poseNow = () => positionToPose(camera.position.toArray(), target(), fov);

  function place(pose) {
    camera.position.set(...poseToPosition(pose, target(), fov));
    camera.lookAt(controls.target);
  }

  function run(pose, seconds, once = false) {
    const blend = seconds > 0 && !reducedMotion.matches ? { from: poseNow(), seconds, spent: 0 } : null;
    script = { pose, blend, once, start: lastNow };
  }

  // The lens while the ridge is up: the setting's, opened up for a shape that fills a
  // picture taller than it was drawn for.
  const seenFov = () => (fits ? fovFor(liveFov, fit.value.y) : liveFov);

  // Sends the lens to the cover's or the setting's, over `seconds`; `snap` skips the move.
  function setLens(toFlat, snap = false, seconds = LENS_SECONDS) {
    flat = toFlat;
    const goal = flat ? COVER_FOV : seenFov();
    if (snap) {
      const pose = poseNow();
      fov = goal;
      place(pose);
    }
    lens = goal === fov ? null : { from: fov, to: goal, seconds, spent: 0 };
  }

  // The cover: the front pose, held until goLive(). The sleeve is seen through the long
  // lens. With no `seconds` the camera is there at once.
  function showCover(seconds = 0) {
    covering = true;
    wander = false;
    run(home, seconds);
    setLens(sleeve, seconds === 0);
  }

  // Opens the lens up and hands the camera over: to `view` if one is given, else it stays
  // in front. With `drift` and no view, it starts a slight wander after `delayMs`, which
  // lasts until the camera is moved by hand.
  function goLive({ view = null, drift = false, delayMs = 0 } = {}) {
    covering = false;
    setLens(false);
    if (view) setView(view);
    else run(home, 0, true);
    wander = drift && !view;
    driftAt = lastNow + delayMs;
  }

  function setDrift(on) {
    wander = on;
    if (!on && script && script.drift) script = null;
    driftAt = lastNow;
  }

  const isDrifting = () => wander;

  // Follows the ridge: `depth` is how far back its rows reach, `tilt` the degrees the front
  // view looks down from, `sleeve` whether it is laid out as one, and `framing` and `target`
  // the scene height an open layout shows and the point it looks at. The camera keeps its
  // direction, its framing and any pan, except that a change of layout sends it to the new
  // front view.
  //
  // A layout may also bring its own limits and motion: `orbit` is `{ azimuth, polar }`, each
  // a `[least, most]` pair of degrees the camera may turn through (azimuth either side of
  // straight in front, polar down from straight above), or `'free'` for no limit;
  // `spin` turns the camera about its target at that many degrees a second while it is
  // left alone; `ownTilt` says the tilt is the layout's and may be level or straight down;
  // `azimuth` is how many degrees to one side of straight in front its front view stands.
  function setLayout(layout) {
    const { depth, tilt, ownTilt = false, sleeve: toSleeve = true, framing = openFraming, target: lookAt = OPEN_TARGET, orbit = null, spin = 0, fits: toFits = false, azimuth: aside = 0 } = layout;
    laid = layout;
    // A shape that fills the picture stands on the floor, so its target rises as it grows taller.
    const next = toSleeve ? [0, SLEEVE_TARGET_Y, -depth / 2] : [lookAt[0], lookAt[1] * (toFits ? fit.value.y : 1), lookAt[2]];
    const rig = JSON.stringify([orbit, spin, ownTilt ? tilt : null, toFits, aside]);
    const changed = toSleeve !== sleeve || rig !== rigNow || (!toSleeve && (framing !== openFraming || next.some((n, i) => n !== centre[i])));
    rigNow = rig;
    const azimuth = orbit?.azimuth ?? [-70, 70];
    const polar = orbit?.polar ?? [20, 88];
    controls.minAzimuthAngle = azimuth === 'free' ? -Infinity : FRONT.azimuth + rad(azimuth[0]);
    controls.maxAzimuthAngle = azimuth === 'free' ? Infinity : FRONT.azimuth + rad(azimuth[1]);
    controls.minPolarAngle = polar === 'free' ? 0.001 : rad(polar[0]);
    controls.maxPolarAngle = polar === 'free' ? Math.PI - 0.001 : rad(polar[1]);
    controls.autoRotate = spin !== 0;
    // The controls' own unit is a full turn every thirty seconds at 2.
    controls.autoRotateSpeed = spin / 6;
    const [leastTilt, mostTilt] = ownTilt ? [0, 89.9] : [MIN_TILT, MAX_TILT];
    if (changed && !script) settle();
    const pose = poseNow();
    const panned = changed ? [0, 0, 0] : target().map((n, i) => n - centre[i]);
    sleeve = toSleeve;
    fits = toFits;
    openFraming = framing;
    front = { azimuth: FRONT.azimuth + rad(aside), polar: rad(90 - Math.min(mostTilt, Math.max(leastTilt, tilt))) };
    centre = next;
    controls.cursor.set(...centre);
    controls.target.set(...centre.map((n, i) => n + panned[i]));
    place(pose);
    // The lens follows a change to or from a shape that fills the picture.
    if (!flat && (lens ? lens.to : fov) !== seenFov()) setLens(false, false, REFOCUS_SECONDS);
    if (!changed) return;
    if (covering) {
      run(home, REHOME_SECONDS);
      setLens(sleeve);
    } else {
      run(home, REHOME_SECONDS, true);
    }
  }

  function setBackground(hex) {
    scene.background.set(hex);
  }

  // The finished picture goes through a chain of filters in turn (filter entries, see
  // src/looks/filter), each reading the one before as a texture. With none that do
  // anything, the scene is drawn straight to the canvas.
  // The scene is drawn into a pass while any chain that reads it exists.
  let scenePass = null;
  // The chain in use, if any, and those made but not yet put on.
  let chain = null;
  const waiting = new Set();

  // With no chain left to read it, the pass's own picture of the scene, as large as the
  // screen and antialiased, is given back.
  function tidyPass() {
    if (!scenePass || chain || waiting.size > 0) return;
    scenePass.dispose();
    scenePass = null;
  }

  // Makes the chain for `entries` without putting it on: null where none of them does
  // anything. `context` is what every filter is given beside the picture. The chain goes
  // to putFilters(), or to dropFilters() if it is never used.
  function makeFilters(entries, context) {
    const filters = entries.filter((entry) => entry.build);
    if (filters.length === 0) return null;
    scenePass ??= pass(scene, camera);
    let colour = scenePass.getTextureNode('output');
    let output = colour;
    // What the filters made beside their output, each `{ frame?, dispose? }`, and the
    // textures made to hand one filter's result to the next.
    const built = [];
    const handed = [];
    try {
      filters.forEach((entry, i) => {
        // Each filter after the first reads the one before from a texture of its own, so a
        // filter that bends the picture is not lost under the next.
        if (i > 0) {
          // The same goes for the ground the one before hands on, which may be as much
          // work as its picture: left as a formula, the next filter would work it out
          // afresh at every point it asks about, several times a pixel.
          const ground = handedBy(output)?.(screenUV);
          if (ground && !ground.isUniformNode && !ground.isConstNode) {
            const drawn = rtt(vec4(ground, 1), null, null, { depthBuffer: false });
            handed.push(drawn);
            handOn(output, (at) => drawn.sample(at).rgb);
          }
          colour = rtt(output, null, null, { depthBuffer: false });
          handed.push(colour);
        }
        // A filter gives back its output node, or `{ output, frame?, dispose? }`.
        const made = entry.build({ ...context, ...inScene(entry, context, colour), pass: scenePass, colour, depth: scenePass.getTextureNode('depth'), uv: screenUV, resolution, pixelRatio, renderer, scene, camera: context.camera, sceneCamera: camera, sceneTarget: controls.target, sceneLead: lead });
        output = made.isNode ? made : made.output;
        if (!made.isNode) built.push(made);
      });
    } catch (error) {
      for (const made of [...built, ...handed]) made.dispose?.();
      tidyPass();
      throw error;
    }
    const made = {
      built,
      pipeline: new RenderPipeline(renderer, output),
      dispose() {
        for (const part of [...built, ...handed]) part.dispose?.();
        made.pipeline.dispose();
      },
    };
    waiting.add(made);
    return made;
  }

  // Puts on a chain that makeFilters() made, or none, in place of the one in use.
  function putFilters(made) {
    const old = chain;
    chain = made;
    if (made) waiting.delete(made);
    // A chain made ahead has been drawn over the look before it, which it is not to remember.
    forgetAll();
    old?.dispose();
    tidyPass();
  }

  // Lets go of a chain that was made and never put on.
  function dropFilters(made) {
    if (!made) return;
    waiting.delete(made);
    made.dispose();
    tidyPass();
  }

  // The new chain is made before the old one is let go, so a filter that fails to build
  // leaves the picture as it was.
  function setFilters(entries, context) {
    putFilters(makeFilters(entries, context));
  }

  // `tick` is the frame's `{ seconds, dt, ... }`, for filters that keep time of their own.
  function frameFilters(tick) {
    lastTick = tick;
    if (chain) for (const made of chain.built) made.frame?.(tick);
  }

  // Compiling a look's shaders holds the picture still for as long as it takes, unless the
  // compiling is asked for ahead of time and left to finish in the background. While a look
  // is being made ready that way, every pipeline its own draws ask for is asked for so,
  // and collected here. A draw whose pipeline is not ready yet is left out.
  let ahead = null;
  let rehearsing = false;
  // Draws of the look being made ready, to be done once with the next frame:
  // `{ before, after }`, either side of the frame's own picture.
  let rehearsal = null;
  // The last frame's tick, for a look's own doings to be tried with.
  let lastTick = null;
  const createPipeline = renderer.backend.createRenderPipeline.bind(renderer.backend);
  // WebGL 2 programs still being linked in the background, each with the promise of its end.
  const linking = new Map();
  renderer.backend.createRenderPipeline = (renderObject, promises) => {
    // `_precompilationState` is set while the renderer works through `compileAsync()`,
    // where a draw nested in another (a picture drawn into a texture) would otherwise
    // compile its pipeline at once.
    const early = ahead && (rehearsing || renderer._precompilationState) ? ahead : null;
    const asked = promises ?? early;
    const before = asked ? asked.length : 0;
    createPipeline(renderObject, asked);
    if (backend === 'webgl2' && asked && asked.length > before) {
      const { pipeline } = renderObject;
      const linked = asked[asked.length - 1];
      linking.set(pipeline, linked);
      linked.then(() => linking.delete(pipeline));
    }
  };
  // The WebGL 2 backend asks about a program every frame until it is linked, and would go
  // on asking for ever about one destroyed meanwhile: a material set up again before its
  // first program is ready has that program dropped for the next. Such a program is
  // destroyed once it has been linked.
  if (backend === 'webgl2') {
    const destroyPipeline = renderer.backend.destroyPipeline.bind(renderer.backend);
    renderer.backend.destroyPipeline = (pipeline) => {
      const linked = linking.get(pipeline);
      if (linked) linked.then(() => destroyPipeline(pipeline));
      else destroyPipeline(pipeline);
    };
  }

  function rehearse(draw) {
    rehearsing = true;
    try {
      draw();
    } finally {
      rehearsing = false;
    }
  }

  // Makes a look ready to be put on without a pause: `groups` hold what it adds to the
  // scene, `made` is its chain of filters, from makeFilters(), or null, and `frame(tick)`,
  // if given, is what else of the look is told once a frame. Resolves when everything the
  // look needs has been compiled, with the picture carrying on meanwhile. One look at a time.
  async function prepare(groups, made, frame = null) {
    const group = new Group();
    group.add(...groups);
    const asked = [];
    ahead = asked;
    const compiled = async () => {
      while (asked.length > 0) await Promise.all(asked.splice(0));
    };
    // The look is drawn the way it will be, which builds every shader it uses and asks for
    // their pipelines. Its chain is drawn over the scene as it is now, just before the
    // frame's own picture, which then covers it.
    const chained = () => made.pipeline.render();
    // Its scene is drawn with its own things in place of those that are on, and with
    // whatever it does for itself each frame done once: into the pass after the frame's
    // picture has been taken from it, or, where the look has no chain, to the canvas
    // before the frame's picture covers it.
    const scened = () => {
      const shown = scene.children.filter((child) => child.visible);
      for (const child of shown) child.visible = false;
      scene.add(...groups);
      try {
        if (lastTick) {
          frame?.(lastTick);
          if (made) for (const part of made.built) part.frame?.(lastTick);
        }
        renderer.setRenderTarget(made ? scenePass.renderTarget : null);
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(null);
        scene.remove(...groups);
        for (const child of shown) child.visible = true;
      }
    };
    const drawn = (before, after) => new Promise((done, failed) => {
      rehearsal = { before, after, done, failed };
    });
    try {
      // The chain first, which also sets the pass up for the scene to be compiled into.
      if (made) await drawn(chained, null);
      // The scene's own things are compiled a piece at a time, as they will be drawn:
      // into the pass where there is a chain, else as the canvas takes them.
      if (made) renderer.setRenderTarget(scenePass.renderTarget);
      const pieces = renderer.compileAsync(group, camera, scene);
      renderer.setRenderTarget(null);
      await pieces;
      await compiled();
      // A draw left out for want of its pipeline hides what the draws after it need. The
      // look is drawn again, with what it has now, until a draw asks for nothing more.
      for (let i = 0; i < MOST_REHEARSALS; i++) {
        await (made ? drawn(chained, scened) : drawn(scened, null));
        if (asked.length === 0) break;
        await compiled();
      }
    } finally {
      if (ahead === asked) ahead = null;
      rehearsal = null;
    }
  }

  // Runs `make` with the canvas's size as it is at full resolution, for a look made while
  // the picture is drawn smaller: it is put on at full resolution.
  function atFullSize(make) {
    const kept = [resolution.value.clone(), pixelRatio.value];
    const size = sizeAt(1);
    resolution.value.set(size.width, size.height);
    pixelRatio.value = size.ratio;
    try {
      return make();
    } finally {
      resolution.value.copy(kept[0]);
      pixelRatio.value = kept[1];
    }
  }

  function setFov(degrees) {
    liveFov = degrees;
    // A lens already on its way from the cover's keeps the time it set out with.
    if (!flat) setLens(false, false, lens ? lens.seconds : REFOCUS_SECONDS);
  }

  // Views are written as they would be through the setting's lens, whatever the camera has
  // now. A camera on its way somewhere is written as being there already, so a view kept
  // straight after one is put on is that view and not a point along the way to it.
  function getView() {
    const pose = script && script.once ? script.pose(0) : poseNow();
    return { position: poseToPosition(pose, target(), liveFov), target: target() };
  }

  // Spends any leftover damping velocity (a drag's coast) so it cannot nudge a view
  // written afterwards: with damping off, one update applies it in full and clears it.
  function settle() {
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
  }

  function setView(view) {
    const opening = { position: poseToPosition(home(), centre, liveFov), target: centre };
    const safe = safeView(view, opening);
    if (!script) settle();
    const from = poseNow();
    controls.target.set(...safe.target);
    const to = positionToPose(safe.position, safe.target, liveFov);
    place(from);
    run(() => to, GLIDE_SECONDS, true);
  }

  // Sends the camera somewhere else round the layout's front view: turned `turn` of the way
  // to one side, its framing multiplied by `zoom`, looking at a point `pan` from the
  // layout's own. All of it stays within what the camera could be moved to by hand.
  function roam({ turn = 0, zoom = 1, pan = [0, 0, 0] }) {
    const limits = { azimuth: [controls.minAzimuthAngle, controls.maxAzimuthAngle], framing: [MIN_FRAMING, MAX_FRAMING] };
    const to = roamedPose(home(), { turn, zoom }, limits);
    if (!script) settle();
    const from = poseNow();
    controls.target.set(...centre.map((n, i) => n + Math.min(TARGET_MARGIN, Math.max(-TARGET_MARGIN, pan[i]))));
    place(from);
    run(() => to, GLIDE_SECONDS, true);
  }

  function resetView() {
    if (!script) settle();
    const from = poseNow();
    controls.target.set(...centre);
    place(from);
    run(home, GLIDE_SECONDS, true);
  }

  // Carries the camera along with a ridge that travels: `point` is where in the world the
  // layout's target should be seen to be, or null for where it is. The camera, its limits
  // and its views all stay as they are about the layout's own target; only the place it is
  // drawn from moves, easing after the point.
  function setLead(point) {
    leading = point;
  }

  // A move by hand takes the camera from any script, and ends the drift for good.
  controls.addEventListener('start', () => {
    script = null;
    dragging = true;
    wander = false;
  });
  controls.addEventListener('end', () => {
    dragging = false;
  });

  // A frame held as it was drawn, for a page that must go on painting it while frozen: the
  // look drawn once into a target of its own, and a pipeline that puts that on the canvas.
  let held = null;

  // Draws the look once more, into the held copy, and shows it. With filters, the chain's
  // last step already gives the finished colours, which are kept as they are; without, the
  // scene is kept as drawn and finished on the way out, as a draw to the canvas would be.
  function hold(now, placed) {
    letGo();
    const size = renderer.getDrawingBufferSize(new Vector2());
    const finished = !!chain;
    const target = new RenderTarget(size.x, size.y, {
      type: finished ? UnsignedByteType : HalfFloatType,
      samples: finished ? 0 : renderer.samples,
      depthBuffer: !finished,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      generateMipmaps: false,
    });
    render(now, placed, target);
    const show = new RenderPipeline(renderer, texture(target.texture));
    show.outputColorTransform = !finished;
    held = { target, show };
    showHeld();
  }

  // Puts the held copy on the canvas again, unchanged.
  function showHeld() {
    held?.show.render();
  }

  function letGo() {
    if (!held) return;
    held.show.dispose();
    held.target.dispose();
    held = null;
  }

  const isHeld = () => held !== null;

  // Moves the lens and the camera on to `now` (ms), then draws. `placed`, if given, is
  // called once the camera is where this frame sees from, before anything is drawn. `into`,
  // if given, is the target drawn into in place of the canvas.
  function render(now = performance.now(), placed = null, into = null) {
    lastNow = now;
    // The time since the last frame, in seconds, and as much of it as a move goes forward by.
    const step = Math.min(Math.max((now - lastUpdate) / 1000, 0), 0.1);
    const moved = Math.min(step, MOST_MOVE_STEP);
    lastUpdate = now;

    if (lens) {
      lens.spent += moved;
      const t = reducedMotion.matches ? 1 : lens.spent / lens.seconds;
      const c = Math.min(1, Math.max(0, t));
      const next = lens.from + (lens.to - lens.from) * c * c * (3 - 2 * c);
      // The camera backs away as the lens lengthens, so the framing holds.
      const pose = poseNow();
      fov = next;
      place(pose);
      if (c >= 1) lens = null;
    }
    camera.fov = fov;
    controls.minDistance = distanceFor(MIN_FRAMING, fov);
    controls.maxDistance = distanceFor(MAX_FRAMING, fov);

    // The drift sways around wherever the camera stands when it begins, easing in.
    if (!script && wander && !dragging && !reducedMotion.matches && now >= driftAt) {
      const base = poseNow();
      run((seconds) => mixPose(base, driftPose(base, seconds), seconds / DRIFT_EASE_SECONDS), 0);
      script.drift = true;
    }

    if (script) {
      const seconds = (now - script.start) / 1000;
      let pose = script.pose(seconds);
      if (script.blend) {
        script.blend.spent += moved;
        const t = script.blend.spent / script.blend.seconds;
        pose = mixPose(script.blend.from, pose, t);
        if (t >= 1) script.blend = null;
      }
      place(pose);
      if (script.once && !script.blend) script = null;
    } else {
      // The time step keeps a spinning camera to the same speed on any screen.
      controls.update(step);
    }
    if (leading) wanted.set(leading[0] - centre[0], leading[1] - centre[1], leading[2] - centre[2]);
    else wanted.set(0, 0, 0);
    lead.lerp(wanted, 1 - Math.exp(-step / LEAD_SECONDS));
    // A point that is not a number would carry the camera off for good.
    if (!Number.isFinite(lead.x + lead.y + lead.z)) lead.set(0, 0, 0);

    // The clip planes follow the camera, so depth stays precise from far away.
    // A layout may ask to see further than that: `reach`, in world units past the target.
    // Such a layout stands on ground that runs on under the camera, so its near plane
    // stays close however far back the camera is.
    const distance = camera.position.distanceTo(controls.target);
    camera.near = laid?.reach ? NEAR : Math.max(NEAR, distance - CLIP_REACH);
    camera.far = distance + (laid?.reach ?? CLIP_REACH);
    camera.updateProjectionMatrix();
    // Drawn from where the lead carries it, and put back for the controls.
    camera.position.add(lead);
    camera.updateMatrixWorld();
    if (placed) placed(camera);
    // Compiling ahead may leave the renderer pointed at a texture between its steps.
    if (renderer.getRenderTarget() !== null) renderer.setRenderTarget(null);
    const tried = rehearsal;
    rehearsal = null;
    let failure = null;
    try {
      if (tried?.before) rehearse(tried.before);
    } catch (error) {
      failure = error;
    }
    // What the rehearsal drew may have taken the place of this frame's own pictures of the
    // surroundings, which are drawn again for the frame's picture.
    if (tried?.before && placed) placed(camera);
    if (into) renderer.setRenderTarget(into);
    if (chain) chain.pipeline.render();
    else renderer.render(scene, camera);
    if (into) renderer.setRenderTarget(null);
    try {
      if (tried?.after && !failure) rehearse(tried.after);
    } catch (error) {
      failure = error;
    }
    if (failure) tried.failed(failure);
    else tried?.done();
    camera.position.sub(lead);
  }

  showCover();

  return {
    renderer, scene, camera, controls, backend, resolution, pixelRatio, fit,
    resize, takeResized, setScale, setFixedSize, setBackground, setFilters, makeFilters, putFilters, dropFilters, prepare, atFullSize, frameFilters, setFov, setDrift, isDrifting, setLayout, setLead, getView, setView, roam, resetView, showCover, goLive, render,
    hold, showHeld, letGo, isHeld,
  };
}
