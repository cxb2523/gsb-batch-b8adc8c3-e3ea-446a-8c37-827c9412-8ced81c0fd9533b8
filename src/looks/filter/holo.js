// A projected hologram: the ridge redrawn in blue-white light on fine horizontal lines,
// hanging in the air of a dimmed room above the projector's glowing base, with a soft haze
// round it, a slight colour fringe at its edges and a faint flicker. Each beat sends a bright
// scan band rising through it from the projector; on a hit, slices of it jump sideways or
// drop out for a moment. The louder the music, the brighter the light.
import { HalfFloatType, Vector4 } from 'three/webgpu';
import { Fn, abs, cos, exp, float, floor, fract, max, min, mix, rand, rtt, sin, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, signal, standoutOf } from '../lib/filter-kit.js';

// The square of a value that may be negative (a shader's pow is undefined there).
const squared = (v) => v.mul(v);

// One line of light every LINE CSS pixels; between lines the light falls to GAP of itself.
const LINE = 3;
const GAP = 0.1;
// The light, linear: deep blue where it is faint, a cool white where it is strongest.
const DEEP = [0.02, 0.42, 1];
const CORE = [0.62, 0.92, 1];
// The ridge's body, where its surfaces can be told: this much light all over them, this much
// more where its lines crowd together, and never more than BODY_MOST, so a line always shows
// brighter than the body behind it.
const BODY = [0.04, 0.9];
const BODY_MOST = 0.32;
// The room behind, as a share of the backdrop's own brightness (on a dark palette, on a
// light one), and how much of its colour it keeps.
const ROOM = [0.2, 0.1];
const ROOM_COLOUR = 0.55;
// How far red and blue part from the rest at the hologram's edges, CSS pixels, and how much
// further in a slice a hit has knocked sideways.
const FRINGE = 1.3;
const FRINGE_KNOCKED = 4;
// The haze of light round the hologram, as a share of the hologram's own light, at rest and
// with the bass full.
const HAZE = [0.22, 0.3];
// Each beat's scan band rises BAND_SPEED screen heights a second from the projector: a sharp
// head BAND_HEAD of the screen's height tall that brightens the light it passes by
// BAND_GAIN, trailing a glow BAND_TRAIL tall that brightens it by BAND_TRAIL_GAIN, the whole
// fading over BAND_FADE seconds. Where the head crosses the beam it lights the air faintly.
const BAND_SPEED = 0.6;
const BAND_HEAD = 0.006;
const BAND_GAIN = 2.4;
const BAND_TRAIL = 0.09;
const BAND_TRAIL_GAIN = 0.8;
const BAND_FADE = 1.3;
const BAND_AIR = 0.05;
// With less motion asked for, the bands brighten the light only this share as much.
const STILL_BANDS = 0.4;
// A slow sweep rises through the hologram all the time, once every SWEEP seconds, music or
// not, brightening it by SWEEP_GAIN.
const SWEEP = 5.5;
const SWEEP_GAIN = 0.35;
// The beam from the projector at the bottom of the screen: how bright it is at its base, and
// how wide it is there and at the top (shares of the screen's height).
const BEAM = 0.07;
const BEAM_WIDE = [0.12, 0.95];
// The emitter: its radii across and down (shares of the screen's height), and its glow.
const EMITTER = [0.34, 0.045];
const EMITTER_GLOW = 0.4;
// The light's brightness at rest and what the level adds.
const GAIN = [0.9, 0.35];
// Slices a hit knocks: at most SLICES at once, each lasting between SLICE_SECONDS, a new lot
// at most every SLICE_GAP seconds; a slice is between SLICE_TALL of the screen's height tall,
// and moves up to SLICE_SHIFT of its width, or drops out.
const SLICES = 3;
const SLICE_SECONDS = [0.07, 0.2];
const SLICE_GAP = 0.2;
const SLICE_TALL = [0.012, 0.07];
const SLICE_SHIFT = 0.035;
const DROP_CHANCE = 0.4;
// The flicker: a gentle waver of the light by FLICKER either way, and now and then a dip to
// DIP of its brightness for DIP_SECONDS.
const FLICKER = 0.035;
// The grain's count of frames starts again every GRAIN_CYCLE seconds.
const GRAIN_CYCLE = 64;
const DIP = 0.8;
const DIP_SECONDS = 0.07;

export default {
  name: 'holo',
  // In a scene the whole picture is taken as light on a dark ground.
  scene: 'lit',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, background, stops, light, time, signals, depth } = context;
    const still = context.still ?? float(0);
    const standout = standoutOf(background, stops);
    const ground = groundOf(context);
    const level = signal(signals, 'level');
    const bass = signal(signals, 'bass');
    const treble = signal(signals, 'treble');
    const pings = signals.pings ?? vec4(99);

    // The projector's lines, in device pixels, whole so every line is alike; set from `frame`.
    const line = uniform(3);
    const lines = uniform(1);
    // Each frame: the flicker, and the slices a hit has knocked, each as (top, bottom,
    // sideways shift, drop-out), all in screen shares.
    const flicker = uniform(1);
    const slices = Array.from({ length: SLICES }, () => uniform(new Vector4(-1, -1, 0, 0)));

    // As the first filter the scene's depth lines up with the picture, so where the ridge's
    // surfaces are can be told, and they are filled with a faint body of light; after another
    // filter the hologram is its lines alone.
    const first = !colour.isRTTNode;
    const surfaceAt = (p) => (first ? step(depth.sample(p).r, 0.99999) : float(0));

    // Each line of light shows the strongest of the ridge's marks across its strip of the
    // picture (r), so a thin line never falls into the dark between two lines, and whether the
    // ridge's surfaces are there (g). One texel per line, a pixel wide.
    const strips = rtt(Fn(() => {
      const at = uv();
      const top = floor(at.y.mul(lines)).mul(line);
      let strongest = float(0);
      for (let k = 0; k < 3; k++) {
        const p = vec2(at.x, top.add(line.mul((k + 0.5) / 3)).div(resolution.y));
        strongest = max(strongest, standout(colour.sample(p).rgb, ground(p)));
      }
      return vec4(strongest, surfaceAt(vec2(at.x, top.add(line.mul(0.5)).div(resolution.y))), 0, 1);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });

    // The haze: the lines' light softened, at a quarter of the screen's size.
    const soft = rtt(vec4(strips.sample(uv()).r, 0, 0, 1), null, null, { type: HalfFloatType, resolutionScale: 0.5, depthBuffer: false });
    const haze = gaussianBlur(soft, 1, 6, { resolutionScale: 0.5 });

    // The room: the backdrop dimmed, and cooled towards grey.
    const deep = vec3(...DEEP);
    const core = vec3(...CORE);
    const room = (at) => {
      const behind = ground(at);
      const dim = mix(ROOM[0], ROOM[1], light);
      return mix(vec3(luma(behind)).mul(vec3(0.85, 0.95, 1.1)), behind, ROOM_COLOUR).mul(dim);
    };
    // The projector: a round emitter seen edge on at the bottom middle, a glowing disc with a
    // brighter rim, and its beam, faint light rising from it and widening as it goes.
    const aspect = resolution.x.div(resolution.y);
    const beam = (at) => {
      const up = float(1).sub(at.y);
      const across = abs(at.x.sub(0.5)).mul(aspect);
      const wide = mix(BEAM_WIDE[0], BEAM_WIDE[1], up);
      const shaft = exp(squared(across.div(wide)).mul(-2)).mul(squared(float(1).sub(up))).mul(BEAM);
      // The emitter's disc, in units of its own radii: 1 on its rim.
      const disc = vec2(across.div(EMITTER[0]), at.y.sub(1 + EMITTER[1] * 0.35).div(EMITTER[1])).length();
      const rim = exp(squared(disc.sub(1).div(0.08)).negate());
      const face = float(1).sub(smoothstep(0.85, 1, disc)).mul(0.25);
      return deep.mul(shaft).add(mix(deep, core, 0.7).mul(rim.add(face)).mul(EMITTER_GLOW));
    };

    // The hologram at screen point `at`.
    const show = (at) => {
      const px = at.mul(resolution);
      // A hit knocks slices sideways or drops them out.
      let shift = float(0);
      let drop = float(0);
      let knocked = float(0);
      for (const slice of slices) {
        const inside = step(slice.x, at.y).mul(step(at.y, slice.y));
        shift = shift.add(inside.mul(slice.z));
        drop = max(drop, inside.mul(slice.w));
        knocked = max(knocked, inside.mul(abs(slice.z).greaterThan(0).select(float(1), float(0))));
      }
      // The light wavers a little along each line, more with the treble.
      const row = floor(px.y.div(line));
      const waver = sin(row.mul(0.37).add(time.mul(2.3))).mul(sin(row.mul(0.071).sub(time.mul(1.1)))).mul(treble.mul(0.6).add(0.25)).mul(pixelRatio).div(resolution.x);
      const x = at.x.sub(shift).add(waver);
      const centre = row.add(0.5).div(lines);
      const fringe = mix(FRINGE, FRINGE_KNOCKED, knocked).mul(pixelRatio).div(resolution.x);
      // Each channel's light: the line's mark over the body's glow, which is brighter where the
      // lines crowd (the haze) and is laid under the line, never over it.
      const glow = haze.getTextureNode().sample(at).r;
      const body = min(glow.mul(BODY[1]).add(BODY[0]), BODY_MOST);
      const lightOf = (t) => t.r.add(t.g.mul(body).mul(float(1).sub(t.r).max(0)));
      const g = lightOf(strips.sample(vec2(x, centre)));
      const r = lightOf(strips.sample(vec2(x.sub(fringe), centre)));
      const b = lightOf(strips.sample(vec2(x.add(fringe), centre)));

      // The lines: bright along each line's middle, dark between.
      const across = fract(px.y.div(line)).sub(0.5);
      const profile = mix(GAP, 1, squared(cos(across.mul(Math.PI))));
      // The scan bands: one rising from the projector for each of the last four beats, and
      // the slow sweep.
      const height = float(1).sub(at.y);
      let bands = float(0);
      let heads = float(0);
      for (const ping of ['x', 'y', 'z', 'w']) {
        const age = pings[ping];
        const from = height.sub(age.mul(BAND_SPEED));
        const fading = exp(age.div(BAND_FADE).negate());
        const head = exp(squared(from.div(BAND_HEAD)).negate());
        const trail = exp(from.div(BAND_TRAIL)).mul(step(from, 0));
        bands = bands.add(head.mul(BAND_GAIN).add(trail.mul(BAND_TRAIL_GAIN)).mul(fading));
        heads = heads.add(head.mul(fading));
      }
      const sweep = exp(squared(fract(time.div(SWEEP)).sub(height).div(0.08)).negate());
      // With less motion asked for, the bands rise as softly as the sweep.
      const lift = float(1).add(bands.mul(mix(1, STILL_BANDS, still))).add(sweep.mul(SWEEP_GAIN));

      // A fine shimmer of grain in the light, thirty times a second. Its count of frames wraps
      // every GRAIN_CYCLE seconds and moves the seed only a little, so the seed stays small
      // enough for the hash to tell neighbouring grains apart however long the page runs.
      const tick = floor(fract(time.div(GRAIN_CYCLE)).mul(GRAIN_CYCLE * 30));
      const grain = rand(vec2(floor(px.x.div(pixelRatio)).add(tick.mul(0.73)), row.add(tick.mul(1.31)))).sub(0.5).mul(0.16).add(1);
      // The light thins out towards the top and the sides, where the projection ends.
      const fade = smoothstep(0, 0.12, at.y).mul(smoothstep(0, 0.06, at.x)).mul(smoothstep(0, 0.06, float(1).sub(at.x)));
      const strength = flicker.mul(fade).mul(float(1).sub(drop.mul(0.9))).mul(lift).mul(mix(GAIN[0], GAIN[0] + GAIN[1], level));
      const hue = (m) => mix(deep, core, smoothstep(0.35, 1, m)).mul(m);
      const lit = vec3(hue(r).x, hue(g).y, hue(b).z).mul(profile).mul(grain).mul(strength);
      const mist = mix(deep, core, 0.3).mul(glow).mul(mix(HAZE[0], HAZE[0] + HAZE[1], bass)).mul(flicker).mul(fade).mul(lift);
      const projector = beam(at);
      const air = mix(deep, core, 0.5).mul(heads.mul(BAND_AIR)).mul(projector.b.div(BEAM).min(1)).mul(flicker);
      return room(at).add(projector).add(lit).add(mist).add(air);
    };

    // A filter after this one sees the dimmed room and the projector's beam behind the ridge.
    const output = handOn(vec4(show(screen), 1), (at) => room(at).add(beam(at)));

    const hits = onsetOf('hit');
    const live = Array.from({ length: SLICES }, () => 0);
    let sinceSlices = Infinity;
    let wavering = 0;
    let dipFor = 0;
    let seen = '';

    function frame({ dt, shared }) {
      const ratio = pixelRatio.value;
      const key = `${resolution.value.x}x${resolution.value.y}@${ratio}`;
      if (key !== seen) {
        seen = key;
        const P = Math.max(3, Math.round(LINE * ratio));
        line.value = P;
        lines.value = Math.ceil(resolution.value.y / P);
        strips.setSize(Math.max(1, Math.round(resolution.value.x)), lines.value);
      }
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;

      // The flicker wavers smoothly and dips now and then; with less motion asked for, the
      // light holds steady.
      wavering += dt;
      dipFor = Math.max(0, dipFor - dt);
      if (!still && dipFor === 0 && Math.random() < dt / 5) dipFor = DIP_SECONDS;
      const waver = Math.sin(wavering * 7.3) * 0.6 + Math.sin(wavering * 12.9 + 1.7) * 0.4;
      flicker.value = still ? 1 : (1 + waver * FLICKER) * (dipFor > 0 ? DIP : 1);

      // A hit knocks a few slices for a moment.
      sinceSlices += dt;
      const fired = hits(s);
      if (fired && !still && sinceSlices >= SLICE_GAP) {
        sinceSlices = 0;
        const count = 1 + Math.floor(Math.random() * SLICES);
        for (let k = 0; k < count; k++) {
          const tall = SLICE_TALL[0] + Math.random() * (SLICE_TALL[1] - SLICE_TALL[0]);
          const top = 0.12 + Math.random() * (0.86 - tall);
          const dropping = Math.random() < DROP_CHANCE;
          const shift = dropping ? 0 : (Math.random() < 0.5 ? -1 : 1) * SLICE_SHIFT * (0.3 + 0.7 * Math.random());
          slices[k].value.set(top, top + tall, shift, dropping ? 1 : 0);
          live[k] = SLICE_SECONDS[0] + Math.random() * (SLICE_SECONDS[1] - SLICE_SECONDS[0]);
        }
      }
      for (let k = 0; k < SLICES; k++) {
        live[k] -= dt;
        if (live[k] <= 0 || still) slices[k].value.set(-1, -1, 0, 0);
      }
    }

    return {
      output,
      frame,
      dispose: () => {
        strips.dispose();
        soft.dispose();
        haze.dispose();
      },
    };
  },
};
