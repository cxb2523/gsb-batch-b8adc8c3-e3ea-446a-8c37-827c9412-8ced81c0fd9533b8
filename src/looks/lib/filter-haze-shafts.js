// Light streaming through smoke, worked out at a low resolution: what a filter's picture
// holds of the ridge's own marks is smeared along the rays from a point, away from it, so
// each line throws a shaft of its light (or, darker than what is behind it, of its shadow)
// through the air on the far side from the light. Two passes, each a few taps along the
// ray, amount to a hundred taps at the cost of twenty: the first gathers a short way
// towards the light, a fixed share of whatever way is left, and the second steps by that
// share over and over, so each of its taps picks up where the one before left off.
//
// Given the scene's depth, a shaft also knows where it is in the scene: it runs on from its
// mark along the line from the lamp through it, and shows only where that is nearer than
// whatever the scene has at that point of the screen, so no shaft shines across a peak
// that stands in front of it.
import { HalfFloatType } from 'three/webgpu';
import { Fn, abs, clamp, dot, exp, float, length, max, mix, mx_noise_float, rtt, screenCoordinate, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { hash21 } from './backdrop-kit.js';
import { standoutOf } from './filter-kit.js';

// Taps in the fine pass and in the coarse one, and how quickly a shaft fades along its
// length (over its whole length, it falls to e to the minus this).
const FINE = 10;
const COARSE = 10;
const FADE = 2.2;
// Ink on a light palette throws a shadow, kept fainter than light would be: a strong one
// would grey a pale page.
const SHADOW = 0.9;
// A shaft shows in full where it is no further away than the scene, give or take the first
// share, and fades out by the second: a shaft running along a row of peaks is as far away
// as they are, and a hard edge there would break it up.
const SLACK = [0.012, 0.09];

// `context` is what the filter's build was given, `ground(point)` what is behind the ridge
// at a screen point, `source` the light's place on the screen (a vec2 uniform, 0 to 1 from
// the top left, which may lie off the screen) and `reach` the shafts' length as a share of
// the way from a point to the light (a float uniform). `spokes` is how many rays the smoke
// breaks the light into about the source. Returns `texture`, the shafts: the colour each
// point gathers from the marks between it and the light, a weighted average; `air`, a
// texture of the smoke at each point (x, 0 to 1) and how brightly the rays cross it
// there (y, about -1 to 1); and `setScale(share)` for the share of the screen's
// resolution they are drawn at, all being soft.
//
// `sight`, if given, places the shafts in the scene: `deep(point)` is how far from the eye
// the scene is at a screen point, along the eye's own axis, and `lamp` one over how far
// the lamp is likewise (a float uniform; 0 or less while the lamp is not in front of the
// eye, when the shafts are left flat).
export function createShafts(context, ground, source, reach, spokes, sight = null) {
  const { colour, resolution, background, stops, light, time } = context;
  const standout = standoutOf(background, stops);
  // The share of the screen's resolution the passes are drawn at, and a quarter of one of
  // their texels, in uv.
  const scale = uniform(1);
  const quarter = vec2(0.25).div(resolution.mul(scale));

  // The marks: how far the picture stands from what is behind it, where it clearly
  // stands out (faint texture from a filter before this one throws no shafts). Four taps a
  // texel, each a quarter of the texel from its middle: each reads the pixels round it, so
  // between them they read every pixel under a texel up to four pixels across, and a line
  // a pixel wide is not missed between them.
  const marks = rtt(Fn(() => {
    const at = uv();
    const behind = ground(at);
    let sum = vec3(0);
    // With them goes one over how far away the nearest thing under the texel is, which is
    // the line that made the mark: a line hides whatever is behind it.
    let nearest = float(0);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const tap = at.add(quarter.mul(vec2(dx, dy)));
      const c = colour.sample(tap).rgb;
      const lineness = smoothstep(0.08, 0.3, standout(c, behind));
      sum = sum.add(c.sub(behind).mul(lineness));
      if (sight) nearest = max(nearest, float(1).div(sight.deep(tap)));
    }
    return vec4(sum.mul(0.25).mul(float(1).sub(light.mul(1 - SHADOW))), sight ? nearest : 1);
  })(), null, null, { type: HalfFloatType, depthBuffer: false });

  // Gathers `input` along the ray from each texel towards the light, one tap for each of
  // `weights`, the tap's share of the way to the light given by `shareOf(i)`.
  const gather = (input, weights, shareOf) => rtt(Fn(() => {
    const at = uv();
    const toward = source.sub(at);
    let sum = vec3(0);
    // What is gathered is light on its way out from the lamp; `a` carries one over how far
    // from the eye it is, the average over all of it by its strength.
    let depths = float(0);
    let strength = float(0);
    const here = sight ? float(1).div(sight.deep(at)) : null;
    weights.forEach((w, i) => {
      const share = shareOf(i);
      const p = at.add(toward.mul(share));
      // Off the screen there is nothing to gather.
      const on = step(0, p.x).mul(step(p.x, 1)).mul(step(0, p.y)).mul(step(p.y, 1));
      const tap = input.sample(p);
      if (!sight) {
        sum = sum.add(tap.rgb.mul(on.mul(w)));
        return;
      }
      // Along a straight line in the scene, one over the distance changes evenly across
      // the screen: from the lamp's, through the tap's, to this point's beyond it.
      const beyond = float(1).div(float(1).sub(share).max(1e-3));
      const inverse = tap.a.mul(beyond).add(sight.lamp.mul(float(1).sub(beyond)));
      const shows = mix(1, smoothstep(here.mul(1 - SLACK[1]), here.mul(1 - SLACK[0]), inverse), step(1e-6, sight.lamp));
      const got = on.mul(w).mul(shows);
      const much = dot(abs(tap.rgb), vec3(1 / 3)).mul(got);
      sum = sum.add(tap.rgb.mul(got));
      depths = depths.add(inverse.mul(much));
      strength = strength.add(much);
    });
    return vec4(sum, sight ? depths.div(strength.max(1e-6)) : 1);
  })(), null, null, { type: HalfFloatType, depthBuffer: false });

  // The share of what is left of the way that the fine pass covers, so that the coarse
  // pass's steps together cover `reach` of it.
  const step1 = float(1).sub(float(1).sub(reach.clamp(0, 0.95)).pow(1 / COARSE));
  // The fine pass's taps barely fade (it covers one of the coarse pass's steps), and each
  // texel starts them at a point of its own so they do not show as steps; the coarse
  // pass's fall away along the shaft. Each set adds up to 1.
  const normal = (list) => list.map((w) => w / list.reduce((a, b) => a + b, 0));
  const fading = (count, over) => normal(Array.from({ length: count }, (_, i) => Math.exp((-FADE * (i + 0.5)) / over)));
  const start = hash21(screenCoordinate.xy);
  const fine = gather(marks, fading(FINE, FINE * COARSE), (i) => step1.mul(start.add(i).div(FINE)));
  const shafts = gather(fine, fading(COARSE, COARSE), (i) => float(1).sub(float(1).sub(step1).pow(i)));

  // The smoke and the rays through it change slowly over the screen.
  const aspect = resolution.x.div(resolution.y);
  const air = rtt(Fn(() => {
    const at = uv();
    const off = at.sub(source).mul(vec2(aspect, 1));
    const rays = mx_noise_float(vec3(off.div(length(off).max(1e-4)).mul(spokes * 0.5), time.mul(0.05)));
    return vec4(smokeOf(at, time, aspect), rays, 0, 1);
  })(), null, null, { type: HalfFloatType, depthBuffer: false });

  const passes = [marks, fine, shafts, air];
  return {
    texture: shafts,
    air,
    // Never coarser than four pixels to a texel, which is as many as the marks' taps cover.
    setScale: (share) => {
      scale.value = Math.min(1, Math.max(share, 0.25));
      for (const pass of passes) pass.setResolutionScale(scale.value);
    },
    dispose: () => { for (const pass of passes) pass.dispose(); },
  };
}

// How thick the smoke is at screen point `at`, 0 to 1 about a middle of 0.55: slow billows
// drifting through. `time` is in seconds, `aspect` the screen's width over its height.
export function smokeOf(at, time, aspect) {
  const p = vec2(at.x.mul(aspect), at.y);
  const broad = mx_noise_float(vec3(p.mul(1.4).add(vec2(time.mul(0.018), time.mul(-0.011))), time.mul(0.03)));
  const fine = mx_noise_float(vec3(p.mul(3.7).add(vec2(time.mul(-0.03), time.mul(-0.02))), time.mul(0.05).add(7)));
  return clamp(broad.mul(0.45).add(fine.mul(0.2)).add(0.55), 0, 1);
}

// The glow round a light at `d` (its distance, in screen heights): a hot core `core`
// across and a halo `halo` wide, each falling off softly.
export const glowOf = (d, core, halo) => exp(d.div(core).pow(2).negate()).add(exp(d.div(halo).negate()).mul(0.35));
