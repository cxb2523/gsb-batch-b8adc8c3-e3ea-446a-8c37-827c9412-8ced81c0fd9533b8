// Weather in the air between the eye and the picture, for a filter: snow or rain falling on
// a few layers at set distances from the eye, each layer an upright cylinder round it. A
// point of a layer is found by the direction it lies in from the eye, so the weather stays
// where it is in the world as the camera turns, and falls straight down whichever way it
// looks. As the first filter it is given the scene's depth, and hides each layer wherever
// something stands nearer than it; after another filter every layer is drawn.
import { atan, dot, float, floor, fract, fwidth, max, normalize, smoothstep, vec2, vec4 } from 'three/tsl';
import { deepOf } from './filter-haze-volume.js';
import { rayThrough } from './camera.js';

// How sharply a layer is cut off where the scene stands in front of it, as a share of
// its distance.
const EDGE = 0.02;

// The line of sight through the screen point `at` (0 to 1 from the top left): `ray`, a
// world direction, `flat` its length across the level, and its heading round the eye
// (`turn`, 0 looking down the ridge, rising to the right) and elevation (`rise`), in
// radians. `camera` is the shared context's camera uniforms.
export function sightOf(at, camera) {
  const ray = rayThrough(vec2(at.x, at.y.oneMinus()), camera);
  const flat = ray.xz.length().max(1e-3);
  return { ray, flat, turn: atan(ray.x, ray.z.negate()), rise: atan(ray.y, flat) };
}

// `context` is what the filter's build was given. Returns:
//   first  whether the scene's depth is there to go by,
//   ray    the pixel's line of sight, a world direction,
//   turn   its heading round the eye and `rise` its elevation, in radians,
//   seen   how far along the line of sight the scene is there (null after another filter),
//   shows  for a distance along the line of sight, how much of what is there shows (1
//          wherever the scene is further off, 0 where it stands nearer),
//   layer  `layer(radius, cell, drift)`, the layer `radius` world units out, its cells
//          `cell` world units across and high (or `[wide, high]`), slid by `drift` (a vec2
//          of world units: along the way the heading runs, and up) so what is in them
//          moves. It gives, for the pixel: `x` and `y` in cells, `id` the cell's own
//          (wrapped round the circle, so the cells meet up behind the eye), `inCell` where
//          the pixel is in it (0 to 1 each way), `size` the cell in world units, `pixel`
//          how much of the world one pixel spans there, `t` how far along the line of
//          sight the layer is, and `height` how high in the world the pixel's point on it is.
export function weatherOf({ colour, depth, uv, camera }) {
  const first = !colour.isRTTNode && !!depth;
  const { ray, flat, turn, rise } = sightOf(uv, camera);
  let seen = null;
  if (first) {
    const ahead = normalize(camera.world.mul(vec4(0, 0, -1, 0)).xyz);
    seen = deepOf(depth, camera)(uv).div(max(dot(ray, ahead), 0.05));
  }

  const layer = (radius, cell, drift) => {
    const [wide, high] = Array.isArray(cell) ? cell : [cell, cell];
    // A whole number of cells round the circle, so it closes without a seam.
    const around = Math.max(3, Math.round((2 * Math.PI * radius) / wide));
    const size = vec2((2 * Math.PI * radius) / around, high);
    const t = float(radius).div(flat);
    const height = camera.position.y.add(ray.y.mul(t));
    const x = turn.div(2 * Math.PI).add(0.5).mul(around).sub(drift.x.div(size.x));
    const y = height.add(drift.y).div(high);
    const id = vec2(floor(x).mod(around), floor(y));
    const pixel = max(fwidth(height), fwidth(x).mul(size.x)).max(1e-5);
    return { x, y, id, inCell: vec2(fract(x), fract(y)), size, pixel, t, height };
  };

  // How much of a layer `t` along the line of sight shows: all of it in front of the scene,
  // none behind, over a short soft edge.
  const shows = (t) => (seen ? smoothstep(t.mul(1 - EDGE), t.mul(1 + EDGE), seen) : float(1));

  return { first, ray, turn, rise, seen, layer, shows };
}
