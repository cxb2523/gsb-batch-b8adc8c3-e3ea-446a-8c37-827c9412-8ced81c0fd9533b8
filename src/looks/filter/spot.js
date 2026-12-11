// Film noir with a single colour: the whole picture in hard silver greys under a fine
// grain, except whatever is near one of the palette's three colours, which keeps its colour
// and swells in it on each beat (on a ridge tinted by height, one band of its heights). A
// drop hands the colour on to the next of the palette's colours.
import { Vector3 } from 'three/webgpu';
import { clamp, float, floor, length, max, min, mix, rand, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, standoutOf, toDisplay, toLinear } from '../lib/filter-kit.js';

// How near a colour must be to the kept one to keep its colour: within this share of the
// way to the palette's nearest other colour, and never nearer than a floor, so stops that
// are close or all the same still keep a colour together. A line is judged by which way its
// colour leads away from what is behind it (a far row faded into the ground leads the same
// way as a near one), measured between unit directions; anything else by its own colour,
// mostly its hue and strength, with a difference in brightness counting BRIGHTNESS as much.
const SHARE = 0.6;
const LINE_FLOOR = 0.18;
const COLOUR_FLOOR = 0.16;
const BRIGHTNESS = 0.35;
// The kept colour's strength, and how much it swells just after a beat (fading over
// SWELL_FADE seconds): stronger by SWELL, brighter by LIFT (so a palette of greys, whose
// kept colour is white, still swells), its reach grown by SPREAD of itself.
const SATURATION = 1.4;
const SWELL = 1;
const LIFT = 0.18;
const SWELL_FADE = 0.35;
const SPREAD = 0.5;
// The greys: how hard the contrast is pushed (0 none, 1 a full S-curve), how much deeper
// the mid-tones are taken on a light palette (a power on them), so ink reads near black on
// the bright page, how dark the corners fall, and the grain: its size in CSS pixels, its
// strength in the mid-tones and how often it changes a second.
const CONTRAST = 0.7;
const DEEPEN = 0.7;
const VIGNETTE = 0.22;
const GRAIN_PX = 1.5;
const GRAIN = 0.045;
const GRAIN_RATE = 24;
// Seconds the colour takes to pass to the next stop after a drop. A drop also fires on
// the first beat after a silence, so one is let pass only once the filter has been on for
// SETTLED seconds and the music has been playing for SOUNDING seconds.
const HANDOVER = 0.8;
const SETTLED = 4;
const SOUNDING = 2.5;

// Linear colour to display values, on the CPU.
const shown = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const displayOf = (c) => new Vector3(shown(c.r), shown(c.g), shown(c.b));
const lumaOf = (v) => 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
const chromaOf = (v) => v.clone().subScalar(lumaOf(v));

export default {
  name: 'spot',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, light } = context;
    const ground = groundOf(context);
    const standout = standoutOf(background, stops);
    // For the colour kept and the one it is passing to: the stop (linear), the other two
    // stops, the stop in display values, and how far its reach goes by colour. Then how far
    // the handover has gone, the beat's swell, and the grain's frame.
    const kept = [0, 1].map(() => ({
      stop: uniform(new Vector3(1, 1, 1)),
      others: [uniform(new Vector3()), uniform(new Vector3())],
      shown: uniform(new Vector3(1, 1, 1)),
      reach: uniform(COLOUR_FLOOR),
    }));
    const handover = uniform(0);
    const swell = uniform(0);
    const grainFrame = uniform(0);
    const wider = swell.mul(SPREAD).add(1);
    const within = (apart, reach) => float(1).sub(smoothstep(reach.mul(0.45), reach, apart));

    // How near a line is to kept colour `k`: its mark (colour less what is behind it, both
    // linear) against the way from what is behind to the stop, and to the other stops.
    const unit = (v) => v.div(length(v).max(1e-4));
    const lineNear = (mark, under, k) => {
      const to = unit(k.stop.sub(under));
      const nearest = min(length(to.sub(unit(k.others[0].sub(under)))), length(to.sub(unit(k.others[1].sub(under)))));
      return within(length(unit(mark).sub(to)), max(nearest.mul(SHARE), LINE_FLOOR).mul(wider));
    };
    // How near a colour (display values) is to kept colour `k`.
    const chroma = (c) => c.sub(luma(c));
    const colourNear = (c, k) => {
      const apart = length(chroma(c).sub(chroma(k.shown))).add(luma(c).sub(luma(k.shown)).abs().mul(BRIGHTNESS));
      return within(apart, k.reach.mul(wider));
    };
    // How far a point is kept, 0 to 1: `rgb` is the picture there and `under` what is
    // behind it (both linear), each as the mean of three reads a device pixel apart across,
    // so a picture split into coloured stripes (a television's phosphors) is judged by the
    // colour the stripes make together.
    const keptAt = (rgb, under) => {
      const mark = rgb.sub(under);
      const isLine = smoothstep(0.04, 0.16, standout(rgb, under));
      const shownHere = toDisplay(rgb);
      const near = (k) => mix(colourNear(shownHere, k), lineNear(mark, under, k), isLine);
      return mix(near(kept[0]), near(kept[1]), handover);
    };

    // The picture at a point, recoloured: `rgb` is its colour (linear), `keep` how far it
    // keeps it.
    const noir = (rgb, keep, at) => {
      const p = toDisplay(rgb);
      const y = luma(p);
      // Silver greys with the contrast pushed, the corners falling off, and grain that is
      // strongest in the mid-tones. The curve works on the range 0 to 1; whatever is
      // brighter than white (a glint, a glow) is carried past it unchanged.
      const shade = clamp(y, 0, 1);
      const s = shade.mul(shade).mul(float(3).sub(shade.mul(2)));
      let grey = mix(shade, s, CONTRAST).pow(light.mul(DEEPEN).add(1)).add(max(y.sub(1), 0));
      const off = at.sub(0.5).mul(vec2(resolution.x.div(resolution.y), 1));
      grey = grey.mul(float(1).sub(smoothstep(0.35, 1.05, length(off)).mul(VIGNETTE)));
      // Grain cells are whole device pixels, as near GRAIN_PX CSS pixels as they can be.
      const grainSize = floor(pixelRatio.mul(GRAIN_PX).add(0.5)).max(1);
      const cell = floor(at.mul(resolution).div(grainSize));
      const grain = rand(cell.add(vec2(grainFrame.mul(7.13), grainFrame.mul(3.71)))).sub(0.5);
      grey = grey.add(grain.mul(GRAIN).mul(shade.mul(shade.oneMinus()).mul(3).add(0.25)));
      // A kept colour is its own colour laid back on the grey, swelling on the beat, a
      // little past white if it is bright, for a glow after this to catch.
      const tint = chroma(p).mul(keep.mul(swell.mul(SWELL).add(SATURATION)));
      return toLinear(vec3(grey.max(0).add(keep.mul(swell).mul(LIFT))).add(tint));
    };

    const across = vec2(float(1).div(resolution.x), 0);
    const judged = (read, at) => read(at.sub(across)).add(read(at)).add(read(at.add(across))).div(3);
    const here = keptAt(judged((p) => colour.sample(p).rgb, uv), judged(ground, uv));
    const output = handOn(vec4(noir(colour.rgb, here, uv), 1), (at) => {
      const under = judged(ground, at);
      return noir(ground(at), keptAt(under, under), at);
    });

    // How far a stop's reach by colour goes: a share of the way to the nearest other stop.
    const reachOf = (i, all) => {
      let nearest = Infinity;
      all.forEach((v, j) => {
        if (j !== i) nearest = Math.min(nearest, chromaOf(v).sub(chromaOf(all[i])).length() + Math.abs(lumaOf(v) - lumaOf(all[i])) * BRIGHTNESS);
      });
      return Math.max(nearest * SHARE, COLOUR_FLOOR);
    };
    const place = (k, i, all) => {
      const { r, g, b } = stops[i].value;
      k.stop.value.set(r, g, b);
      k.others.forEach((u, n) => {
        const o = stops[(i + 1 + n) % 3].value;
        u.value.set(o.r, o.g, o.b);
      });
      k.shown.value.copy(all[i]);
      k.reach.value = reachOf(i, all);
    };

    // The kept stop: the top of the palette first, so the ridge's crests keep the colour.
    let keeping = 2;
    let next = 2;
    let passing = -1;
    let beatSwell = 0;
    let grainClock = 0;
    let on = 0;
    let playing = 0;
    const beaten = onsetOf('beat');
    const dropped = onsetOf('drop');

    function frame({ dt, shared }) {
      const signals = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      on += dt;
      playing = (signals.silence?.value ?? 0) > 0.5 ? 0 : playing + dt;
      const drop = dropped(signals);
      if (drop && passing < 0 && on >= SETTLED && playing >= SOUNDING) {
        next = (keeping + 1) % 3;
        passing = 0;
      }
      if (passing >= 0) {
        // With less motion asked for the colour passes on more slowly.
        passing += dt / (HANDOVER * (still ? 2.5 : 1));
        const t = Math.min(passing, 1);
        handover.value = t * t * (3 - 2 * t);
        if (passing >= 1) {
          keeping = next;
          passing = -1;
          handover.value = 0;
        }
      }
      const all = stops.map((u) => displayOf(u.value));
      place(kept[0], keeping, all);
      place(kept[1], next, all);
      // The swell is gentler with less motion asked for.
      if (beaten(signals)) beatSwell = still ? 0.4 : 1;
      beatSwell *= Math.exp(-dt / SWELL_FADE);
      swell.value = beatSwell;
      // The grain holds still with less motion asked for, as a texture of the film.
      if (!still) grainClock += dt;
      grainFrame.value = Math.floor(grainClock * GRAIN_RATE) % 997;
    }

    return { output, frame };
  },
};
