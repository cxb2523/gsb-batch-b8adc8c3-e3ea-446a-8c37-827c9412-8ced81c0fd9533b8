// Small pieces the backdrops share: hashes that hold up for any input, soft lines, light
// that turns to ink on a light background, where the scene's camera is looking, the floor
// and the ridge as a pixel sees them.
import { Vector2, Vector3 } from 'three/webgpu';
import { abs, clamp, cos, dot, exp, float, floor, fract, fwidth, int, length, mix, pow, screenCoordinate, sin, smoothstep, step, uniform, vec2, vec3 } from 'three/tsl';
import { rayThrough } from './camera.js';

// A number from 0 to 1 that looks random, for a vec2. No sine, so it is the same on every
// GPU and holds for negative and large inputs (after Dave Hoskins' "hash without sine").
export const hash21 = (p) => {
  const q = fract(vec3(p.x, p.y, p.x).mul(0.1031));
  const r = q.add(dot(q, q.yzx.add(33.33)));
  return fract(r.x.add(r.y).mul(r.z));
};

// Two such numbers for a vec2.
export const hash22 = (p) => {
  const q = fract(vec3(p.x, p.y, p.x).mul(vec3(0.1031, 0.103, 0.0973)));
  const r = q.add(dot(q, q.yzx.add(33.33)));
  return fract(r.xx.add(r.yz).mul(r.zy));
};

// One for a float.
export const hash11 = (x) => {
  const q = fract(float(x).mul(0.1031));
  const r = q.mul(q.add(33.33));
  return fract(r.mul(r.add(r)));
};

// 1 on whole-number values of `v`, falling to 0 within `width` pixels either side. Where
// the lines crowd closer than a few pixels apart they fade to their average, so a grid
// running off into the distance turns to an even haze instead of shimmering.
export const gridLine = (v, width = 1) => {
  const step = fwidth(v).max(1e-5);
  const line = smoothstep(0, float(width), abs(fract(v.sub(0.5)).sub(0.5)).div(step)).oneMinus();
  return mix(line, step.mul(width).min(1), smoothstep(0.12, 0.4, step));
};

// `base` with `amount` of `colour` added as light on a dark background, or stained towards
// a darker `colour` like ink on a light one. `light` is the shared uniform, 1 on a light
// background, so the same picture suits either without being rebuilt.
export const lift = (base, colour, amount, light) => mix(
  base.add(colour.mul(amount)),
  base.mul(mix(vec3(1), colour.mul(0.45), clamp(amount, 0, 1))),
  light,
);

// A little noise, about one step of an 8-bit screen, that keeps smooth gradients from
// showing bands.
export const dither = () => hash21(screenCoordinate.xy).sub(0.5).div(255);

// The screen point `uv` (0 to 1 from the bottom left) in units of the screen's height,
// with the origin in the middle: y runs from -0.5 to 0.5, x as far as the screen is wide.
export const centred = (uv, resolution) => vec2(uv.x.sub(0.5).mul(resolution.x.div(resolution.y)), uv.y.sub(0.5));

// Stars are drawn at their brightest where a cell of theirs is at least this many pixels
// across, and not at all under the first, between which they fade.
const CROWDED = [1.5, 4];
// The widest a star is drawn, as its radius over the width of its cell.
const STAR_FILLS = 0.28;

// Stars at the centred point `p`: in each cell of a grid `cells` to the screen's height,
// `share` of the cells hold one star, somewhere in the middle of the cell, round and about
// `size` pixels across whatever the cell size, most of them faint and a few bright. With
// `time`, each twinkles by up to `twinkle` at a pace of its own. Returns the light at `p`.
export const stars = (p, { cells, share = 0.3, seed = 0, resolution, size = 1, time = null, twinkle = 0 }) => {
  const g = p.mul(cells).add(seed * 37.7);
  const id = floor(g);
  const pick = hash21(id);
  const at = hash22(id.add(19.19)).mul(0.6).add(0.2);
  // A cell's width in pixels.
  const cell = resolution.y.div(cells);
  const pixels = length(fract(g).sub(at)).mul(cell);
  const bright = pow(hash21(id.add(7.7)), 4).mul(0.85).add(0.15);
  // No star is so wide for its cell that the cell's edges would cut it square.
  const radius = bright.mul(1.1).add(0.55).mul(size).min(cell.mul(STAR_FILLS));
  // Drawn so small that the cells are only a few pixels across, the stars would run
  // together into a grain: they fade out instead.
  const apart = smoothstep(CROWDED[0], CROWDED[1], cell);
  let light = exp(pixels.div(radius).pow(2).negate()).mul(bright).mul(step(pick, share)).mul(apart);
  if (time) light = light.mul(sin(time.mul(mix(1.5, 5, pick)).add(pick.mul(91))).mul(twinkle).add(1));
  return light;
};

// A signal by name, or `fallback` if the sound analysis does not provide it.
export const signal = (signals, name, fallback = 0) => signals?.[name] ?? float(fallback);

// Follows `target` from `current`, with a time constant of `tau` seconds, over `dt`.
export const follow = (current, target, dt, tau) => current + (target - current) * (1 - Math.exp(-dt / Math.max(tau, 1e-3)));

// A scene's sky is a dome (see scene/backdrop.js): its picture is as a level camera with
// this lens, in degrees, would see it, so that one radian of turn or of height is
// `DOME_ZOOM` picture heights.
export const DOME_LENS = 30;
export const DOME_ZOOM = 1 / (2 * Math.tan((DOME_LENS * Math.PI) / 360));

// The direction a point of a sky's picture is seen along: `x` picture heights to the right
// of straight ahead, `v` above the horizon. A vec3 of length 1: x to the right, y up, z
// straight ahead. On a dome it is the direction the point truly lies in; in a picture
// painted on the screen it is where the point would lie on one.
export const skyward = (x, v) => {
  const turn = x.div(DOME_ZOOM);
  const height = v.div(DOME_ZOOM).clamp(-1.5, 1.5);
  return vec3(sin(turn).mul(cos(height)), sin(height), cos(turn).mul(cos(height)));
};

// Where the scene's camera is looking, as uniforms a picture can follow, updated from a
// backdrop's `frame`. `horizon` is the height on screen (0 bottom, 1 top) of the level
// horizon, which may be off the screen; `azimuth` the heading (0 straight at the ridge) and
// `pitch` how far it looks down, in radians; `zoom` how many screen heights one radian
// spans. `shift` (centred units) is how far a picture infinitely far away has moved on
// the screen as the camera turned: added to a centred point, it keeps that picture still
// in the world. It is gathered turn by turn at the lens of the moment, so a change of lens
// alone moves nothing, and not at all through a lens as long as the cover's, where the
// smallest turn would sweep the picture across many screens.
export function createView() {
  const view = { horizon: uniform(0.6), azimuth: uniform(0), pitch: uniform(0), zoom: uniform(1), shift: uniform(new Vector2()) };
  const dir = new Vector3();
  let last = null;
  view.update = (camera) => {
    camera.getWorldDirection(dir);
    const down = Math.asin(Math.min(Math.max(-dir.y, -1), 1));
    const heading = Math.atan2(dir.x, -dir.z);
    const half = Math.max((camera.fov * Math.PI) / 360, 1e-3);
    const zoom = 1 / (2 * Math.tan(half));
    view.horizon.value = Math.min(Math.max(0.5 + (0.5 * Math.tan(down)) / Math.tan(half), -10), 10);
    view.azimuth.value = heading;
    view.pitch.value = down;
    view.zoom.value = zoom;
    if (last && camera.fov >= 10) {
      const turned = Math.atan2(Math.sin(heading - last.heading), Math.cos(heading - last.heading));
      view.shift.value.x += turned * zoom;
      view.shift.value.y -= (down - last.down) * zoom;
    }
    last = { heading, down };
  };
  return view;
}

// Where the eye's `ray` meets the level floor at height `y0`: the world `point`, its
// `distance` along the ray, the `ray` itself, and `down`, whether the ray falls at all.
export const floorAlong = (ray, camera, y0 = 0) => {
  const distance = camera.position.y.sub(y0).div(ray.y.negate().max(1e-4));
  return { ray, distance, point: camera.position.add(ray.mul(distance)), down: ray.y.lessThan(0) };
};

// The same for the view ray through the screen point `uv`.
export const floorHit = (uv, camera, y0 = 0) => floorAlong(rayThrough(uv, camera), camera, y0);

// Which point along the ridge (0 bass to 1 treble) stands in line with the eye's `ray`,
// measured where the ray crosses the upright plane through row `k` (an int node).
export const alongIn = (ray, camera, ridge, k) => {
  const z = ridge.rowAt(k).z;
  const reach = z.sub(camera.position.z).div(ray.z.min(-1e-4));
  return camera.position.x.add(ray.x.mul(reach)).div(ridge.wide.mul(ridge.WIDTH)).add(0.5);
};

// The live row's level at `along`, averaged over the newest `rows` rows so it breathes
// rather than flickers. 0 outside the row.
export const recentLevel = (ridge, along, rows = 3) => {
  let sum = float(0);
  for (let back = 0; back < rows; back++) sum = sum.add(ridge.levelAt(along, int(back)));
  const inside = along.greaterThanEqual(0).and(along.lessThanEqual(1));
  return inside.select(sum.div(rows), float(0));
};
