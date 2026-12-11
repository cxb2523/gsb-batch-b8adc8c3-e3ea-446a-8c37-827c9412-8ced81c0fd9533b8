// A floor of polished tiles laid in checks, level out to the horizon, as the first
// ray-traced pictures had under their chrome balls: the ridge's sheet is the same floor,
// heaved up into hills by the music, and everything that stands on it shows in the polish.
// The floor is solid, so what is dropped on it bounces and rolls.
//
// What a scene takes is listed by slot, as in sea.js.
import { Color, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { cameraPosition, length, mix, normalize, positionView, positionWorld, screenUV, smoothstep, vec2, vec3 } from 'three/tsl';
import { dither } from '../lib/backdrop-kit.js';
import { KEY } from '../lib/flock.js';
import { SEEN, landRules } from '../lib/land-kit.js';
import { calmSky } from '../lib/line-metal.js';
import { airOver, horizonOf, paintedSky } from '../lib/scene-kit.js';
import { checks, polished, tileColours } from '../lib/tiles.js';

// How far the floor reaches from the middle of the ridge each way: past the camera's far
// clip from any of the views it is seen from.
const REACH = 5000;
// Rows in front of the live row: four that always lie level and two the live row's peaks
// ramp down over. Then the rows at the far end that sink into the floor.
const APRON = 6;
const EBB = 6;
const GROUND = 0;
// The floor fades into the sky towards the horizon, between these shares of the way to
// the camera's far clip, so its far edge is never seen.
const FADE_FROM = 0.55;
const FADE_TO = 0.97;
// The air over the floor: clear nearer than `from`, in world units from the camera, then
// paling with distance, to all but `left` of what it will ever be in `reach` further.
const HAZE = { from: 260, reach: 1500, left: 1 / Math.E };
// The air's colour is the sky's along the same line, read this many sizes down the sky's
// smaller copies, so that what is in the sky does not show through what stands far off.
const HAZE_BLUR = 5;
// The sky's pale band at the horizon, for a sky the scene paints itself: how high it
// reaches on the screen, in screens, and how strongly it lifts the background.
const BAND = 0.25;
const BAND_LIFT = 0.08;
// Where the surroundings are captured from, over the middle of the ridge.
const CENTRE = [0, 2.5, -5];
// What mirrors the scene shows the floor in place of the sky from the horizon down, eased
// in over this much of a direction's downward part.
const FLOOR_BY = 0.02;

export default {
  name: 'vapor',
  shapes: ['flat'],
  lines: ['tiles'],
  objects: ['balls', 'cubes', 'teapots', 'prisms', 'busts', 'columns', 'torus', 'tubecube', 'cones'],
  backdrops: ['retrosun', 'dusk', 'daydream', 'plain', 'summer', 'moons', 'smokies', 'gasgiant', 'eclipse', 'aurora', 'stargazer', 'nebula', 'glyphfall', 'cinders'],
  rules: landRules(GROUND),
  // Seen from low over the floor, all but level with it and a little to one side, close
  // enough that the ridge fills about half the picture, with the horizon across the middle.
  layout: { sleeve: false, azimuth: -8.91, tilt: 2.01, framing: 19.05, target: [-1.67, 4.82, -5.89], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  build: (s) => {
    const { surroundings, world } = s.more;

    // The sky over the floor is the backdrop's, a dome, where it has a picture.
    const dome = s.sky?.dome ?? null;
    const place = () => surroundings.place({ centre: CENTRE, level: GROUND, dome });
    place();

    // Under no dome, the scene paints a sky of its own: the palette's background, lifting
    // to a pale band along the horizon. `at` is a screen point, 0 to 1 from the bottom left.
    const horizon = horizonOf(s);
    const skyAt = paintedSky(s, horizon, { band: BAND, lift: BAND_LIFT });
    // What is behind this pixel, and the sky a level surface with the normal `n` mirrors
    // at it: the dome as it is seen from under the floor's level, or the painted sky at the
    // pixel flipped about the horizon.
    const here = vec2(screenUV.x, screenUV.y.oneMinus());
    const behind = dome ? s.sky.ground : skyAt(here);
    const skyBelow = dome ? (n) => surroundings.skyBelow({ n }) : () => skyAt(vec2(here.x, horizon.mul(2).sub(here.y)));

    // The sky over the direction `d`, from anywhere, a direction below the horizon taken
    // as far above it: the air's colour that way, and what lights the floor.
    const skyOver = (d, blur = null) => surroundings.skyOr(surroundings.sky(vec3(d.x, d.y.abs(), d.z), blur), calmSky(s, d));
    // The floor as it is met by a line of sight along `d` from the world point `from`,
    // worked out where the line strikes it: its checks there, mirroring the sky, through
    // the air between.
    const { pale, dark } = tileColours(s);
    const up = vec3(0, 1, 0);
    const floorAlong = (d, from) => {
      const reach = from.y.sub(GROUND).max(0).div(d.y.negate().max(1e-3));
      const struck = from.add(d.mul(reach));
      const tile = polished({ colour: mix(dark, pale, checks(struck)), world: struck, normal: up, eye: d.negate(), show: ({ bounce }) => skyOver(bounce), sky: skyOver });
      return mix(tile, skyOver(d, HAZE_BLUR), airOver(reach, HAZE));
    };
    // What is seen along the direction `d` from the world point `from` (by default, the
    // pixel's own), for whatever mirrors it or is seen through: the sky, or below the
    // horizon the floor. With `blur` it is the sky's colour thereabouts alone.
    const skyAlong = (d, blur = null, from = positionWorld) => (blur === null ? mix(skyOver(d), floorAlong(d, from), smoothstep(0, FLOOR_BY, d.y.negate())) : skyOver(d, blur));

    // The floor's mirror, and the sheet's: what stands over the level, or else the sky,
    // which on a surface that is far from level gives way to what it would show otherwise.
    const mirror = ({ n, room }) => surroundings.mirror({ n, room: mix(room, skyBelow(n), smoothstep(0.92, 0.985, n.y)) });

    // The air between: far off, whatever is on the floor goes over to what is behind it,
    // so the floor meets the sky in a haze, not a line.
    const depth = positionView.z.negate();
    const distant = smoothstep(s.camera.far.mul(FADE_FROM), s.camera.far.mul(FADE_TO), depth);
    const hazed = (colour) => mix(colour, behind, airOver(depth, HAZE));
    // The same air for a thing standing far off in the scene, as any camera sees it: the
    // thing goes over to the sky along the line it is seen by.
    const air = (colour) => {
      const away = positionWorld.sub(cameraPosition);
      return mix(colour, skyOver(normalize(away), HAZE_BLUR), airOver(length(away), HAZE));
    };

    // The floor: the tiles, darker under things over them, mirroring what stands on them,
    // and fading into the sky well before the camera's far clip. It is in no picture of
    // the surroundings: whatever mirrors the scene works the floor out for itself, where
    // its line of sight strikes it, which is sharper than a picture.
    const tiles = polished({
      colour: mix(dark, pale, checks(positionWorld)),
      world: positionWorld,
      normal: up,
      from: s.camera.position,
      show: ({ n }) => surroundings.mirror({ n, room: skyBelow(n) }),
      sky: skyOver,
      shadow: world.shade(positionWorld),
    });
    const material = new MeshBasicNodeMaterial();
    material.colorNode = hazed(mix(tiles, behind, distant));
    // The ridge's sheet lies level at the same height where it is calm, and wins there.
    material.polygonOffset = true;
    material.polygonOffsetFactor = 4;
    material.polygonOffsetUnits = 4;
    const geometry = new PlaneGeometry(REACH * 2, REACH * 2);
    geometry.rotateX(-Math.PI / 2);
    const object = new Mesh(geometry, material);
    object.position.y = GROUND;
    object.frustumCulled = false;
    const unread = surroundings.reader(object, null);

    return {
      ...(!dome && { colour: skyAt(s.uv).add(dither()) }),
      object,
      ridge: {
        apron: APRON,
        ebb: EBB,
        mirror,
        haze: hazed,
        air,
        sky: skyAlong,
        reflect: surroundings.reflect,
        reader: surroundings.reader,
        // The dark patch under each thing.
        shade: world.shade,
        // The key light things are lit by, as the tiles' glint has it.
        light: { direction: new Vector3(...KEY).normalize(), colour: new Color(1, 1, 1) },
      },
      // Kept where this scene wants it, should another made meanwhile have moved it.
      frame: place,
      dispose() {
        unread();
        surroundings.unplace(dome);
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
