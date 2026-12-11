// A lamp's own light in smoky air, worked out in the scene's space. The scene is drawn once
// more each frame as the lamp sees it, which gives how far the lamp's light gets in each
// direction before something stops it. Then, for each point of the screen, the light the
// smoke scatters towards the eye is added up along the line of sight, from the eye as far
// as whatever the scene shows there: a peak in front of the lamp hides the light behind it
// and throws a shadow through the air on this side of it, and the gaps between peaks let
// beams through.
import { DepthTexture, HalfFloatType, Matrix4, PerspectiveCamera, RenderTarget, RendererUtils, Vector3 } from 'three/webgpu';
import { Fn, Loop, abs, atan, dot, exp, float, floor, int, length, max, min, mix, normalize, rtt, screenCoordinate, step, tan, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { hash21 } from './backdrop-kit.js';
import { rayThrough } from './camera.js';

// The lamp's view: it looks along the ridge, as far to either side as SIDE times the
// distance ahead and as far up and down as RISE times it, between NEAR and FAR world
// units away, drawn VIEW pixels across. Light going any other way meets nothing.
const SIDE = 6.1;
const RISE = 3;
const NEAR = 0.2;
const FAR = 160;
const VIEW = 1536;
// Steps along each line of sight, set closer together where the lamp is nearer; the lamp
// is taken to be CORE world units across, which keeps its light finite beside it.
const STEPS = 24;
const CORE = 1.2;
// A point counts as lit if it is no further from the lamp than what the lamp sees that
// way, give or take this (world units, and this share of the distance).
const BIAS = [0.06, 0.012];
// The smoke scatters light forwards more than back: 0 for evenly, towards 1 for a beam.
const FORWARD = 0.35;
// The light is added up no further from the eye than this (world units).
const SIGHT = 220;
// How alike in depth two points of the screen must be to share light, as a share of
// their depth: the light is worked out coarsely and must not spill over an edge.
const EDGE = 0.03;

// How far from the eye, along its own axis, the scene is at a screen point: `depth` is the
// scene's depth texture and `camera` the shared context's camera uniforms.
export const deepOf = (depth, camera) => (at) => camera.near.mul(camera.far).div(camera.far.sub(camera.far.sub(camera.near).mul(depth.sample(at).r)));

// `context` is what the filter's build was given (first in the chain, so its `depth` is
// the scene's own), `range` how far the lamp's light carries (a float uniform, world
// units) and `beside` a texture drawn at the same size as the light, to be read with it.
// Returns `at(point)`, for a screen point: `beside` there (rgb) and the lamp's light
// scattered towards the eye (a), both taken only from points as deep in the scene as that
// one; `frame(lamp)`, to be called each frame with the lamp's place in the world; and
// `setScale(share)`, the share of the screen's resolution the light is worked out at.
export function createVolume(context, range, beside) {
  const { depth, resolution, camera, renderer, scene } = context;
  const deep = deepOf(depth, camera);

  const view = new RenderTarget(VIEW, Math.round((VIEW * RISE) / SIDE), { depthTexture: new DepthTexture() });
  const reached = texture(view.depthTexture);
  const eye = new PerspectiveCamera((Math.atan(RISE) * 360) / Math.PI, SIDE / RISE, NEAR, FAR);
  // Set each frame: where the lamp is, and the matrix that takes a world point to its view.
  const lampAt = uniform(new Vector3());
  const lampView = uniform(new Matrix4());

  const scale = uniform(1);
  const lit = rtt(Fn(() => {
    const at = uv();
    const from = camera.position;
    const along = rayThrough(vec2(at.x, at.y.oneMinus()), camera);
    const ahead = normalize(camera.world.mul(vec4(0, 0, -1, 0)).xyz);
    const end = min(deep(at).div(max(dot(along, ahead), 0.05)), SIGHT);
    // The steps are spread evenly over the angle the line of sight turns through as seen
    // from the lamp, which puts them where its light is strongest and cancels the light's
    // falling off with distance.
    const toLamp = lampAt.sub(from);
    const nearest = dot(toLamp, along);
    const off = max(dot(toLamp, toLamp).sub(nearest.mul(nearest)), 0).add(CORE * CORE).sqrt();
    const first = atan(nearest.negate().div(off));
    const last = atan(end.sub(nearest).div(off));
    const start = hash21(screenCoordinate.xy);
    const white = float(0).toVar();
    Loop({ start: int(0), end: int(STEPS), name: 'i' }, ({ i }) => {
      const t = nearest.add(off.mul(tan(mix(first, last, float(i).add(start).div(STEPS)))));
      const p = from.add(along.mul(t));
      const out = p.sub(lampAt);
      const far = length(out).max(1e-3);
      // Where the lamp sees this point, and whether anything stands between them.
      const clip = lampView.mul(vec4(p, 1));
      const ndc = clip.xy.div(max(clip.w, 1e-3));
      const within = step(NEAR, clip.w).mul(step(abs(ndc.x), 1)).mul(step(abs(ndc.y), 1));
      const where = vec2(ndc.x.mul(0.5).add(0.5), ndc.y.mul(-0.5).add(0.5));
      const stop = float(NEAR * FAR).div(float(FAR).sub(reached.sample(where).r.mul(FAR - NEAR)));
      const clear = mix(1, step(clip.w, stop.add(BIAS[0]).add(clip.w.mul(BIAS[1]))), within);
      // Smoke throws more of the light on the way it was going than back.
      const cosine = dot(out.div(far), along.negate());
      const thrown = float(1 - FORWARD * FORWARD).div(float(1 + FORWARD * FORWARD).sub(cosine.mul(2 * FORWARD)).pow(1.5));
      white.addAssign(clear.mul(thrown).mul(exp(far.div(range).negate())));
    });
    return vec4(white.mul(last.sub(first)).div(off.mul(STEPS)), 0, 0, 1);
  })(), null, null, { type: HalfFloatType, depthBuffer: false });

  // The four coarse points round a screen point, each counted as far as it is as deep in
  // the scene as the point itself.
  const at = (point) => {
    const size = floor(resolution.mul(scale));
    const grid = point.mul(size).sub(0.5);
    const corner = floor(grid);
    const part = grid.sub(corner);
    const here = deep(point);
    let sum = vec4(0);
    let weight = float(0);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const q = corner.add(vec2(dx + 0.5, dy + 0.5)).div(size).clamp(0, 1);
      const near = (dx ? part.x : part.x.oneMinus()).mul(dy ? part.y : part.y.oneMinus());
      const alike = exp(abs(deep(q).sub(here)).div(here.mul(EDGE)).negate());
      const w = near.mul(alike).add(1e-4);
      sum = sum.add(vec4(beside.sample(q).rgb, lit.sample(q).r).mul(w));
      weight = weight.add(w);
    }
    return sum.div(weight);
  };

  let saved;
  function frame(lamp) {
    eye.position.copy(lamp);
    eye.lookAt(lamp.x, lamp.y, lamp.z + 1);
    eye.updateMatrixWorld();
    lampAt.value.copy(lamp);
    lampView.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    saved = RendererUtils.resetRendererState(renderer, saved);
    renderer.setRenderTarget(view);
    renderer.render(scene, eye);
    RendererUtils.restoreRendererState(renderer, saved);
  }

  return {
    at,
    frame,
    setScale: (share) => {
      scale.value = Math.min(1, Math.max(share, 0.25));
      lit.setResolutionScale(scale.value);
    },
    dispose: () => {
      view.depthTexture.dispose();
      view.dispose();
      lit.dispose();
    },
  };
}
