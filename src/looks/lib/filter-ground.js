// What is behind the ridge, as a filter's own input shows it. A filter tells the ridge's
// marks from the backdrop by comparing its picture with this ground at the same point.
//
// The first filter sees the scene as drawn, so its ground is the backdrop itself. A second
// filter sees the first one's result, where the backdrop may have been folded, bent or
// replaced; the first says what became of it by handing on a ground of its own with
// `handOn`. A filter that hands nothing on is taken to have left the backdrop in place.
//
// A scene has no such ground: its land, its sky and the ridge are one lit picture, whatever
// the palette. A filter that depends on telling marks from ground says in its entry's
// `scene` what to take for the ground there (see `inScene`), or `false` to be left out of
// scenes altogether.
import { Color } from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';

const handed = new WeakMap();

// The grey that a scene's highlights stand out from, in linear colour.
const HIGHLIGHT = 0.65;
// What a filter's `scene` can ask for as the ground of a scene: black, so the whole picture
// is marks, as light is on a dark palette; a mid grey, so that only its highlights are; or
// the picture itself, so that nothing is a mark and the whole of it is ground.
const GROUNDS = {
  lit: () => () => vec3(0),
  highlights: () => () => vec3(HIGHLIGHT),
  ground: (colour) => (at) => colour.sample(at).rgb,
};
// The palette such a filter is given with it: a dark one, on a black background.
const BLACK = uniform(new Color(0));
const DARK = uniform(0);

// What changes in a filter's build context for the scene it is in: nothing with no scene
// (`context.scenic`), or for an entry that asks for nothing. `colour` is the picture the
// filter reads.
export function inScene(entry, context, colour) {
  const make = context.scenic ? GROUNDS[entry.scene] : null;
  return make ? { ground: make(colour), background: BLACK, light: DARK, fixed: true } : null;
}

// Records, against the output node a filter returns, the ground of that output:
// `groundAfter(uv)` gives what is behind the ridge at a screen point (0 to 1 from the top
// left) once the filter has done its work. Returns `output`, for convenience.
export function handOn(output, groundAfter) {
  handed.set(output, groundAfter);
  return output;
}

// The ground a filter handed on with its `output`, if it did.
export const handedBy = (output) => handed.get(output);

// The ground for a filter's input, as a function of a screen point. `context` is what the
// filter's `build` was given.
export function groundOf({ colour, ground, background, fixed }) {
  // In a scene the ground is what the filter's own entry asked for, whatever came before.
  if (fixed) return ground;
  // A filter after the first reads the one before through a texture made from its output.
  const before = colour?.isRTTNode ? handed.get(colour.node) : undefined;
  return before ?? ground ?? (() => background);
}
