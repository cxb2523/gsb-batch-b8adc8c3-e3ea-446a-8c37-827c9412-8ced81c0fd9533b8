// A picture blurred to several widths at once, for a filter whose blur changes from place to
// place: each level is the one before at half its size, spread by a small gaussian across
// and then down, so the levels are about 1.5, 3.4, 7 and 14 CSS pixels soft (the gaussian's
// spread) and the coarse ones cost next to nothing. The first level is drawn at one texel
// to a CSS pixel whatever the pixel ratio, so the widths hold on any screen. Make one inside
// a filter's build function, call `frame` once a frame and `dispose` when done.
import { HalfFloatType, Vector2 } from 'three/webgpu';
import { Fn, rtt, uniform, uv, vec2 } from 'three/tsl';

// Seven taps a pass, one texel of the level apart, weighted as a gaussian 1.5 texels wide.
const WEIGHTS = [0.271, 0.217, 0.111, 0.0366];

// How soft each level is, in CSS pixels: the spread of the gaussian it amounts to.
export const PYRAMID_SOFTNESS = [1.5, 3.35, 6.87, 13.8];

// `read(point)` gives the picture (a vec4) at a screen point, 0 to 1 from the top left.
// Returns the levels as texture nodes, finest first, read with `.sample(point)`.
export function createPyramid(read, levels = PYRAMID_SOFTNESS.length) {
  const passes = [];
  const texels = [];
  const kept = [];
  let tap = read;
  for (let k = 0; k < levels; k++) {
    // One texel of this level, in uv.
    const texel = uniform(new Vector2(1, 1));
    texels.push(texel);
    const before = tap;
    // Across: each tap falls between four texels of the level before (or pixels of the
    // picture), so it reads their average and nothing between taps is skipped.
    const across = rtt(Fn(() => {
      const at = uv();
      let sum = before(at).mul(WEIGHTS[0]);
      for (let i = 1; i < WEIGHTS.length; i++) {
        const o = vec2(texel.x.mul(i), 0);
        sum = sum.add(before(at.add(o)).add(before(at.sub(o))).mul(WEIGHTS[i]));
      }
      return sum;
    })(), null, null, { type: HalfFloatType, depthBuffer: false });
    // Down: the same gaussian, over texels of the same size.
    const down = rtt(Fn(() => {
      const at = uv();
      let sum = across.sample(at).mul(WEIGHTS[0]);
      for (let i = 1; i < WEIGHTS.length; i++) {
        const o = vec2(0, texel.y.mul(i));
        sum = sum.add(across.sample(at.add(o)).add(across.sample(at.sub(o))).mul(WEIGHTS[i]));
      }
      return sum;
    })(), null, null, { type: HalfFloatType, depthBuffer: false });
    passes.push(across, down);
    kept.push(down);
    tap = (p) => down.sample(p);
  }

  let seen = '';
  // Sizes the levels to the canvas: `resolution` in device pixels (a Vector2) and the
  // pixel ratio.
  function frame(resolution, ratio) {
    const key = `${resolution.x}x${resolution.y}@${ratio}`;
    if (key === seen) return;
    seen = key;
    for (let k = 0; k < levels; k++) {
      const scale = Math.min(1, 1 / Math.max(ratio, 1e-3)) / 2 ** k;
      passes[2 * k].setResolutionScale(scale);
      passes[2 * k + 1].setResolutionScale(scale);
      // As three sizes the render targets it resizes itself.
      texels[k].value.set(1 / Math.max(1, Math.floor(resolution.x * scale)), 1 / Math.max(1, Math.floor(resolution.y * scale)));
    }
  }

  return { levels: kept, frame, dispose: () => { for (const pass of passes) pass.dispose(); } };
}
