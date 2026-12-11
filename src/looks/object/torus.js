// Great chrome rings afloat in the sky far beyond the ridge, turning slowly over and
// wandering a little about where they hang. They have no weight and touch nothing; the
// sea mirrors them, and they mirror the sky.
import { Quaternion, TorusGeometry, Vector3 } from 'three/webgpu';
import { mix, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';

// The tube's radius, for a ring of radius 1.
const TUBE = 0.3;
// How finely it is made: steps round the tube, and round the ring.
const FINE = [40, 128];
// How far a ring is tipped over before it turns, in radians.
const TIPPED = 1.1;
// How far chrome takes the colour of the palette's highest colour.
const TINTED = 0.18;
// Each ring: where it hangs and its radius, in world units; the axis it turns over about
// and the seconds a turn takes; how far it wanders each way, and the seconds a round of
// its wandering takes.
const PLACES = [
  { at: [-62, 21, -205], size: 12, axis: [0.35, 1, 0.2], period: 46, wander: [10, 1.5, 8], round: 150 },
  { at: [24, 45, -390], size: 17, axis: [1, 0.3, -0.4], period: 64, wander: [16, 2.5, 12], round: 210 },
  { at: [-235, 46, -450], size: 22, axis: [-0.2, 0.5, 1], period: 80, wander: [22, 3, 16], round: 260 },
];

export default {
  name: 'torus',
  most: PLACES.length,
  weightless: true,
  chance: 0.3,
  build: (o) => {
    const axes = PLACES.map(({ axis }) => new Vector3(...axis).normalize());
    // The ring lies tipped towards the camera's side of the scene before it turns.
    const tipped = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), TIPPED);
    const turn = new Quaternion();
    const at = { x: 0, y: 0, z: 0 };
    const move = (place, clock, i) => {
      const round = (clock / place.round) * Math.PI * 2 + i * 2.1;
      at.x = place.at[0] + Math.cos(round) * place.wander[0];
      at.y = place.at[1] + Math.sin(round * 2) * place.wander[1];
      at.z = place.at[2] + Math.sin(round) * place.wander[2];
      turn.setFromAxisAngle(axes[i], (clock / place.period) * Math.PI * 2 + i).multiply(tipped);
      return { at, turn };
    };
    const colour = mix(vec3(0.9), o.stops[2], TINTED);
    return standing(o, new TorusGeometry(1, TUBE, ...FINE), shiny(o, { colour, gloss: 1, afar: true }), PLACES, { move });
  },
};
