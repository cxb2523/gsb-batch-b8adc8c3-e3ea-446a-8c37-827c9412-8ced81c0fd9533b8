// What scenes are made from: the level horizon as the camera sees it, a sky painted in the
// palette's colours for a scene under no dome, and how thick the air is over a distance.
import { exp, mix, vec3, vec4 } from 'three/tsl';

// The height on the screen, 0 at the bottom and 1 at the top, of the level horizon as the
// camera sees it this frame: where a level direction straight ahead lands.
export const horizonOf = (s) => {
  const ahead = s.camera.world.mul(vec4(0, 0, -1, 0)).xyz;
  const level = vec3(ahead.x, 0, ahead.z).normalize();
  const seen = s.camera.viewProjection.mul(vec4(level, 0));
  return seen.y.div(seen.w).mul(0.5).add(0.5);
};

// A sky in the palette's colours, for a scene under no dome: the background, lifting to a
// pale band along the horizon, `band` screens high and lifting the background by `lift`.
// Gives back the sky at a screen point, 0 to 1 from the bottom left.
export const paintedSky = (s, horizon, { band, lift }) => {
  const pale = mix(mix(s.background, mix(s.stops[1], vec3(1), 0.5), lift), mix(s.background, vec3(1), 0.55), s.light);
  return (at) => mix(s.background, pale, exp(at.y.sub(horizon).div(band).pow(2).negate()));
};

// How much of the air's own colour shows over `far` world units of it, 0 to 1: none nearer
// than `from`, then thickening with distance, to all but `left` of what it will ever be
// in `reach` further.
export const airOver = (far, { from, reach, left }) => exp(far.sub(from).max(0).div(reach).mul(Math.log(left))).oneMinus();
