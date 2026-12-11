// Light through smoke, as in a club with the haze machine on: a lamp burns behind the far
// end of the ridge, the air is thick and slowly billowing, and every bright line throws a
// shaft of light away from the lamp through it, so the whole picture fans out in beams
// from one point. As the first filter it is given the scene itself, and places the light
// in it: the ridge hides the lamp where it stands in front of it and throws shadows
// through the lamp's light in the smoke, and no shaft shines across anything that stands
// nearer than it. After another filter there is only that filter's picture to go by, and
// the lamp and its shafts are drawn across it flat. On a light palette
// the lines throw shadows through a pale mist instead. The bass and the beat lengthen and
// brighten the shafts; the lamp drifts with the music.
import { Vector2, Vector3, WebGPUCoordinateSystem } from 'three/webgpu';
import { abs, exp, float, length, max, mix, sign, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { signal } from '../lib/filter-kit.js';
import { createShafts, glowOf } from '../lib/filter-haze-shafts.js';
import { createVolume, deepOf } from '../lib/filter-haze-volume.js';

// Where the lamp stands in the world: this far behind the ridge's last row, this high
// over the floor, swaying this far either side of the middle (world units), at this pace
// (turns a second of the music's own clock).
const BEHIND = 2;
const HIGH = 0.8;
const SWAY = 3.2;
const SWAY_PACE = 0.02;
// The shafts: their length as a share of the way to the lamp, at rest and how much more
// the bass and the beat make them; their brightness likewise; and the most light they can
// add where many lines' shafts cross, which they ease towards rather than piling up.
const REACH = [0.22, 0.2, 0.2];
const SHINE = [2.2, 1.6, 2.2];
const FULLEST = 0.6;
// The beat's swell: how fast it comes and goes, in seconds.
const SWELL_IN = 0.12;
const SWELL_OUT = 0.5;
// The bass is followed this smoothly, in seconds, so the shafts breathe rather than flicker.
const BASS_SECONDS = 0.25;
// The smoke: how much of the room's light it holds on a dark palette (a share of the
// palette's line colours), how pale it makes a light one, and how much it veils the lines.
const SMOKE = 0.015;
const MIST = 0.3;
const VEIL = 0.25;
// The lamp: its core and halo (screen heights), how much its light lifts the smoke round
// it, and the beams it throws of its own: how many about the lamp, and how far they reach
// (screen heights).
const CORE = 0.012;
const HALO = 0.09;
const LAMP = 1;
const SPOKES = 14;
const SPOKE_REACH = 0.5;
const SPOKE_LIGHT = 0.16;
// How much of the shafts' light the rays about the lamp take away between them.
const STREAKS = 0.6;
// The shafts are drawn at this many texels to a CSS pixel each way: they are soft along
// their length, and this keeps them sharp enough across it.
const SHAFT_SCALE = 0.5;
// With the scene to go by, the lamp's own light is worked out in it: how far it carries
// through the smoke (world units), at rest and how much further the bass and the beat
// send it; how bright it is; how much of it shows between the rays about the lamp and
// along them; and how much more of a light palette's mist shows where it falls.
const RANGE = [10, 7, 9];
const PLAIN = 0.3;
const BEAMS = [0.3, 1.5];
const MIST_LIT = 1.4;

export default {
  name: 'haze',
  // Its beams come off the ridge's lines, and in a scene they come off everything.
  scene: false,
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, stops, light, signals, ridge, depth } = context;
    const level = signal(signals, 'level');
    const ground = groundOf(context);
    // Set each frame: where the lamp is on the screen, how far the shafts reach and how
    // bright they are, and how hard the lamp flares.
    const source = uniform(new Vector2(0.5, 0.4));
    const reach = uniform(REACH[0]);
    const shine = uniform(SHINE[0]);
    const flare = uniform(0);
    // How deep in the scene the lamp is, as the scene's depth is kept. Only the first filter
    // is shown the scene itself, whose depth says where the ridge stands in front of the
    // lamp: four taps about a point, so the ridge's edge cuts the lamp's light softly.
    const lampDepth = uniform(1);
    const first = !colour.isRTTNode && !!depth;
    const half = vec2(0.5).div(resolution);
    const clear = (at) => {
      if (!first) return float(1);
      const hidden = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => step(depth.sample(at.add(half.mul(vec2(x, y)))).r, lampDepth));
      return float(1).sub(hidden.reduce((a, b) => a.add(b)).mul(0.25));
    };
    // With a scene to go by, the shafts know how deep in it they are, and the lamp's own
    // light is worked out in its space. Set each frame: one over how far from the eye the
    // lamp is (0 while it is not in front of it), and how far its light carries.
    const scened = first && !!(context.renderer && context.scene);
    const lampInverse = uniform(0);
    const range = uniform(RANGE[0]);
    const shafts = createShafts(context, ground, source, reach, SPOKES, scened ? { deep: deepOf(depth, context.camera), lamp: lampInverse } : null);
    const volume = scened ? createVolume(context, range, shafts.texture) : null;

    const aspect = resolution.x.div(resolution.y);
    // The room's light, which the smoke holds, and the lamp's own, both from the palette's
    // colours; by day, warm white.
    const room = stops[0].add(stops[1]).add(stops[2]).div(3);
    const lamp = mix(mix(stops[2], vec3(1), 0.4), vec3(1, 0.9, 0.72), light);

    // The air at screen point `at`: what is behind the ridge there seen through the smoke,
    // lit by the lamp and crossed by the shafts. Everything but the lines themselves.
    // Seen from the lamp, the smoke lets more of its light through in some directions than
    // others: rays turning slowly about it, which run through the shafts too.
    const air = (behind, at) => {
      const off = at.sub(source).mul(vec2(aspect, 1));
      const d = length(off);
      const thickness = shafts.air.sample(at);
      const smoke = thickness.x;
      const rays = thickness.y;
      const swollen = flare.mul(0.6).add(level.mul(0.3)).add(1);
      const glow = glowOf(d, CORE, HALO).mul(swollen).mul(clear(at));
      const eased = (gathered) => sign(gathered).mul(float(1).sub(exp(abs(gathered).div(FULLEST).negate()))).mul(FULLEST);
      const streaked = mix(1 - STREAKS, 1, smoothstep(-0.6, 0.6, rays));
      const dark = behind.add(room.mul(SMOKE).mul(smoke));
      if (volume) {
        // The shafts, and the lamp's own light as the smoke scatters it this way, brightest
        // along the rays; on a light palette it shows as more of the mist.
        const got = volume.at(at);
        const own = got.a.mul(swollen).mul(smoke).mul(mix(BEAMS[0], BEAMS[1], smoothstep(0.05, 0.8, rays))).mul(PLAIN);
        const pale = mix(behind, vec3(1), smoke.mul(MIST).mul(own.mul(MIST_LIT).add(0.6)).min(1));
        const thick = mix(dark, pale, light);
        const beam = eased(got.rgb.mul(shine).mul(smoke).mul(streaked).add(lamp.mul(own).mul(float(1).sub(light))));
        return max(thick.add(beam).add(lamp.mul(glow).mul(LAMP).mul(mix(1, 0.45, light))), vec3(0));
      }
      const spokes = smoothstep(0.05, 0.8, rays).mul(float(1).sub(smoothstep(0, SPOKE_REACH, d))).mul(SPOKE_LIGHT);
      const lit = lamp.mul(glow.add(spokes.mul(smoke)).mul(LAMP));
      // Light adds to the dark; on a light palette the mist pales the ground instead.
      const pale = mix(behind, vec3(1), smoke.mul(MIST));
      const thick = mix(dark, pale, light);
      const beam = eased(shafts.texture.sample(at).rgb.mul(shine).mul(smoke).mul(streaked));
      return max(thick.add(beam).add(lit.mul(mix(1, 0.45, light))), vec3(0));
    };

    const behind = ground(uv);
    const lines = colour.rgb.sub(behind).mul(float(1).sub(shafts.air.sample(uv).x.mul(VEIL)));
    // A filter after this one sees the smoke and the light in it as what is behind the ridge.
    const output = handOn(vec4(max(air(behind, uv).add(lines), vec3(0)), 1), (at) => air(ground(at), at));

    const world = new Vector3();
    const seen = new Vector3();
    let bass = 0;
    let swell = 0;
    let shown = 0;
    function frame({ dt, shared, camera, values }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      const ratio = pixelRatio.value;
      if (ratio !== shown) {
        shown = ratio;
        shafts.setScale(Math.min(1, SHAFT_SCALE / Math.max(ratio, 1e-3)));
        volume?.setScale(Math.min(1, SHAFT_SCALE / Math.max(ratio, 1e-3)));
      }
      bass += ((s.bass?.value ?? 0) - bass) * (1 - Math.exp(-dt / BASS_SECONDS));
      const beat = still ? 0 : s.beat?.value ?? 0;
      swell += (beat - swell) * (1 - Math.exp(-dt / (beat > swell ? SWELL_IN : SWELL_OUT)));
      reach.value = REACH[0] + REACH[1] * bass + REACH[2] * swell;
      range.value = RANGE[0] + RANGE[1] * bass + RANGE[2] * swell;
      shine.value = SHINE[0] + SHINE[1] * bass + SHINE[2] * swell;
      flare.value = swell;

      // The lamp behind the far end of the ridge, swaying, seen through the camera; if the
      // camera has swung round past it, it is left above the top of the screen. Rows that
      // come towards the camera start ahead of the origin and run back from there.
      if (!camera) return;
      const rows = Math.max(ridge?.u.rows.value ?? values?.rows ?? 80, 2);
      const spacing = ridge?.u.spacing.value ?? values?.spacing ?? 0.3;
      const towards = (ridge?.u.flow.value ?? 0) >= 0.5;
      const far = (towards ? ridge?.LEAD ?? 0 : 0) - (rows - 1) * spacing;
      const clock = s.clock?.value ?? 0;
      world.set(SWAY * Math.sin(2 * Math.PI * SWAY_PACE * clock), HIGH, far - BEHIND);
      volume?.frame(world);
      seen.copy(world).applyMatrix4(camera.matrixWorldInverse);
      lampInverse.value = seen.z > -camera.near ? 0 : -1 / seen.z;
      if (seen.z > -camera.near) {
        source.value.set(0.5, -0.5);
        lampDepth.value = 0;
      } else {
        world.project(camera);
        source.value.set((world.x + 1) / 2, (1 - world.y) / 2);
        // Never as deep as the empty sky, which nothing stands in front of.
        const deep = camera.coordinateSystem === WebGPUCoordinateSystem ? world.z : (world.z + 1) / 2;
        lampDepth.value = Math.min(Math.max(deep, 0), 0.9999995);
      }
    }

    return {
      output,
      frame,
      dispose: () => {
        shafts.dispose();
        volume?.dispose();
      },
    };
  },
};
