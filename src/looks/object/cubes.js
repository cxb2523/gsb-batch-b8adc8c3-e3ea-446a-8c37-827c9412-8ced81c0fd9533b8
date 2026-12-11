// Cubes checked in the palette's lowest and highest colours, dropped on the beat to bounce
// and tumble. Each is a ball to the world, a little larger than the cube is wide, so it
// rolls as the cube tumbles. Without a solid surface to land on, a shape has none.
import { BoxGeometry } from 'three/webgpu';
import { dot, floor, length, mix, select, smoothstep, uv, vec3 } from 'three/tsl';
import { dropped, shiny } from '../lib/object-kit.js';

// Each cube's edge, in the order they are shown, and the radius of the ball it is to the
// world, as a share of its edge.
const EDGES = [1.3, 1, 1.15, 0.9, 1.2, 1.05];
const BALL = 0.6;
const BOUNCE = 0.35;
// Checks along each edge, and how much of what is round it the finish shows.
const CHECKS = 3;
const GLOSS = 0.3;
// Where the lowest and highest colours are this close or closer (as a distance between
// colours), the checks are the lowest and a contrast with it instead, eased in up to the
// further distance; and how far that contrast is from the colour.
const ALIKE = 0.1;
const APART = 0.2;
const CONTRAST = 0.55;

const luma = (c) => dot(c, vec3(0.2126, 0.7152, 0.0722));

export default {
  name: 'cubes',
  most: EDGES.length,
  needs: 'surface',
  build: (o) => {
    const [low, , high] = o.stops;
    // A contrast with the lowest colour: towards white on a dark colour, and on a pale one
    // towards the darker of the ink and the background.
    const darker = select(luma(o.ink).lessThan(luma(o.background)), o.ink, o.background);
    const contrast = mix(low, select(luma(low).lessThan(0.5), vec3(1), darker), CONTRAST);
    const other = mix(contrast, high, smoothstep(ALIKE, APART, length(high.sub(low))));
    const at = floor(uv().mul(CHECKS));
    const checked = mix(low, other, at.x.add(at.y).mod(2));
    return dropped(o, new BoxGeometry(1, 1, 1), shiny(o, { colour: checked, gloss: GLOSS }), EDGES, { radiusOf: (edge) => edge * BALL, bounce: BOUNCE });
  },
};
