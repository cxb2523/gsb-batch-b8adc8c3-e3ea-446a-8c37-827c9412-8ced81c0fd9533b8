// An arcade monitor seen up close: the picture fed to it at a low line count and drawn as
// fat scanlines whose beam swells where it is bright, through a phosphor mask, with a haze of
// light scattered in the glass, the colours parting towards the corners, and the curved tube
// in a dark bezel that mirrors its glow under a soft glare. The bass swells the beam and the
// haze; a drop makes the picture lose its vertical hold and roll once.
import { HalfFloatType, Vector2 } from 'three/webgpu';
import { Fn, abs, clamp, exp, float, floor, length, max, min, mix, mod, rand, rtt, sign, sin, smoothstep, sqrt, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { onsetOf, standoutOf } from '../lib/filter-kit.js';

// The picture as the monitor is fed it: a line every LINE CSS pixels down the tube and a
// sample every COLUMN across. Each sample is read from TAPS taps (across, down) spread to
// the middles of the samples and lines either side, nearer taps counting for more, so fine
// patterns are smoothed away rather than beating against the grid. It takes the average
// there plus KEEP of the strongest mark (a tap's difference from what is behind it), so a
// thin line keeps its strength on the coarse grid, shared between two lines when it falls
// between them.
const LINE = 4;
const COLUMN = 2;
const TAPS = [4, 9];
const KEEP = 0.85;
// The analogue signal's softness along a line: a blur SMEAR samples wide (its standard
// deviation), centred LAG samples late, so edges trail a little to the right.
const SMEAR = 0.5;
const LAG = 0.3;
// The beam's height, as the spread of its profile in lines, for a dark line and a fully lit
// one; the bass fattens it by up to BASS_BEAM more. SHAPE (0 to 1) flattens the profile's
// top and steepens its sides away from a Gaussian's.
const BEAM = [0.15, 0.4];
const BASS_BEAM = 0.3;
const SHAPE = 0.25;
// Brightness given back for the dark gaps between lines and the light the mask stops.
const GAIN = 2.5;
// The phosphor mask, fixed to the screen's pixels: each stripe a whole number of device
// pixels near one CSS pixel, letting MASK_DARK of the other two colours through. Where a
// stripe is more than one device pixel wide it is broken into slots SLOT stripes tall, the
// break letting SLOT_DARK through, the slots of neighbouring triads staggered.
const MASK_DARK = 0.28;
const SLOT = 3;
const SLOT_DARK = 0.45;
// Misconvergence: the red gun lands this share further from the middle than the green, the
// blue this share nearer, so colours part towards the corners.
const CONVERGE = 0.0035;
// The tube's curve: how much a line bows across the screen, and a column down it.
const WARP = [0.032, 0.05];
// The bezel, as shares of the screen's height: its width round the glass, the round of the
// opening's corners, the lip sloping down to the glass, the black glass left between the
// picture and the lip, and the round of the picture's own corners.
const BEZEL = 0.06;
const CORNER = 0.045;
const BEVEL = 0.013;
const MARGIN = 0.014;
const RASTER_CORNER = 0.03;
// The picture's edge fades out over this many CSS pixels, as a beam's does.
const RASTER_SOFT = 2.5;
// Light scattered in the glass: a close glow and a wide halo round bright parts, which the
// bass swells by up to BASS_GLOW times more. On a light palette, where the whole picture
// is bright, it is LIGHT_HAZE as strong, so dark lines keep their contrast.
const GLOW = 0.07;
const HALO = 0.03;
const BASS_GLOW = 1.2;
const LIGHT_HAZE = 0.5;
// Unlit glass (linear colour); the dimming towards the tube's edges; the shadow the lip
// casts on the glass, how far in it reaches and how dark it is at the edge; a thin rim of
// light where the glass curves away under the lip, and its strength.
const GLASS = [0.0035, 0.004, 0.004];
const DIM = 0.3;
const SHADOW = [0.012, 0.55];
const RIM = 0.012;
// Past the picture's edge the glass mirrors it, this strongly, fading over this share of
// the screen's height; the scattered light runs on past the edge over SPILL.
const EDGE_MIRROR = 0.3;
const EDGE_FADE = 0.007;
const SPILL = 0.012;
// A soft glare of a light in the room on the glass: its strength, and its place and size as
// shares of the glass's half-size.
const GLARE = 0.016;
const GLARE_AT = [-0.48, -0.58];
const GLARE_SIZE = [0.46, 0.24];
// The bezel's plastic (linear colour); how strongly its lip and its face mirror the
// picture; how far from the glass the reflection reaches (a share of the screen's height);
// and the light caught along the crease where lip meets face.
const PLASTIC = [0.0055, 0.0052, 0.005];
const REFLECT = [0.4, 0.14];
const REACH = 0.04;
const CREASE = 0.005;
// Interlace: alternate fields sit this share of a line apart and differ this much in
// signal, changing sixty times a second.
const INTERLACE = 0.08;
const FLICKER = 0.015;
// A drop: the vertical hold slips and the picture rolls once through the screen in this
// many seconds, with a blanking bar this share of its height between one frame and the next.
const ROLL_SECONDS = 0.9;
const BLANK = 0.08;
// While the hold is lost the lines wander sideways by up to SWAY of the screen's width, and
// the first lines of each frame, FLAG_LINES of them as a share of the frame, bend by FLAG.
const SWAY = 0.004;
const FLAG = 0.03;
const FLAG_LINES = 0.06;
// Easing for the bass, in seconds: how fast the beam swells and how slowly it settles.
const SWELL = [0.06, 0.25];

// The signed distance from `p` to a box of half-size `half` with corners rounded by `r`,
// negative inside; all in the same units.
const roundedBox = (p, half, r) => {
  const q = abs(p).sub(half).add(r);
  return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(r);
};

export default {
  name: 'arcade',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, time, background, stops, light } = context;
    const standout = standoutOf(background, stops);
    const ground = groundOf(context);

    // Set each frame: the feed's columns and lines, the lines in a whole frame with its
    // blanking, how many lines the picture has slipped, how badly the hold is lost (0 to 1),
    // the interlaced field (-1 or 1, 0 with less motion), the eased bass, and the width of a
    // phosphor stripe in device pixels.
    const grid = uniform(new Vector2(1, 1));
    const total = uniform(1);
    const roll = uniform(0);
    const lost = uniform(0);
    const field = uniform(0);
    const swell = uniform(0);
    const stripe = uniform(1);
    const sized = [];
    const made = [];

    // The monitor's feed for a picture: a texel a sample, from the patch of picture about
    // it, then smeared along the line as an analogue signal is.
    const feedOf = (reduce) => {
      const source = rtt(reduce, 1, 1, { type: HalfFloatType, depthBuffer: false });
      const smear = Fn(() => {
        const step1 = float(1).div(grid.x);
        let sum = vec3(0);
        let weight = 0;
        for (let k = -3; k <= 3; k++) {
          const w = Math.exp(-0.5 * ((k + LAG) / SMEAR) ** 2);
          sum = sum.add(source.sample(uv().add(vec2(step1.mul(k), 0))).rgb.mul(w));
          weight += w;
        }
        return vec4(sum.div(weight), 1);
      })();
      const signal = rtt(smear, 1, 1, { type: HalfFloatType, depthBuffer: false });
      sized.push(source, signal);
      made.push(source, signal);
      return signal;
    };

    // The taps over a sample, as [across, down, weight, row]: across from the middle of the
    // sample before to the middle of the one after, down from the middle of the line above
    // to the middle of the line below, each counting less the further it is from the middle.
    const taps = [];
    const rows = [];
    for (let j = 0; j < TAPS[1]; j++) rows.push(((j + 0.5) / TAPS[1]) * 2 - 1);
    for (let i = 0; i < TAPS[0]; i++) {
      const across = ((i + 0.5) / TAPS[0]) * 2 - 1;
      rows.forEach((down, j) => taps.push([across, down, (1 - Math.abs(across)) * (1 - Math.abs(down)), j]));
    }
    const weights = taps.reduce((sum, [, , w]) => sum + w, 0);
    const rowWeights = rows.map((down) => 1 - Math.abs(down));
    const rowTotal = rowWeights.reduce((sum, w) => sum + w, 0);

    // The feed carries the square root of the picture's light, as a video signal carries
    // its brightness rather than its light, so a thin dark line keeps its weight when it is
    // averaged with bright ones; the tube squares it back.
    const feed = feedOf(Fn(() => {
      const patch = vec2(1).div(grid);
      const sum = vec3(0).toVar();
      const marks = vec3(0).toVar();
      const best = vec4(0, 0, 0, -1).toVar();
      // What is behind the ridge changes slowly, so one read serves a row of taps.
      const behind = rows.map((down) => ground(uv().add(patch.mul(vec2(0, down)))));
      const behindSignal = behind.map((g) => sqrt(max(g, vec3(0))));
      for (const [x, y, w, row] of taps) {
        const c = max(colour.sample(uv().add(patch.mul(vec2(x, y)))).rgb, vec3(0));
        const signal = sqrt(c);
        const mark = signal.sub(behindSignal[row]).mul(w);
        sum.addAssign(signal.mul(w));
        marks.addAssign(mark);
        const score = standout(c, behind[row]).mul(w);
        best.assign(score.greaterThan(best.a).select(vec4(mark, score), best));
      }
      return vec4(sum.add(best.rgb.mul(weights).sub(marks).mul(KEEP)).div(weights), 1);
    })());
    // The glow and the halo, blurred at the feed's own coarse size, so they cost little. A
    // sample is half as wide as it is tall on the screen, so the blur steps twice as far
    // across as down to come out round.
    const glow = gaussianBlur(feed, vec2(2, 1), 2);
    const halo = gaussianBlur(glow.getTextureNode(), vec2(2, 1), 3, { resolutionScale: 0.25 });
    made.push(glow, halo);
    const glowTex = glow.getTextureNode();
    const haloTex = halo.getTextureNode();

    // The tube at screen point `at`, showing the feed read by `read(point)` (a point in the
    // picture, 0 to 1 from the top left), with its glow and halo read the same way. With
    // `converge` false the three guns land together, which costs a third of the reads.
    const tube = (at, read, readGlow, readHalo, converge) => {
      const aspect = resolution.x.div(resolution.y);
      // Lengths in screen heights from the middle, y down.
      const p = at.sub(0.5).mul(vec2(aspect, 1));
      const opening = vec2(aspect.mul(0.5).sub(BEZEL), 0.5 - BEZEL);
      const toGlass = roundedBox(p, opening, CORNER);
      const half = opening.sub(MARGIN);
      const flat = p.div(half);
      // The curved glass: lines bow away from the middle, so the picture bulges.
      const bent = flat.mul(flat.yx.mul(flat.yx).mul(vec2(WARP[0], WARP[1])).add(1));
      const pixel = float(1).div(resolution.y);
      const css = pixelRatio.div(resolution.y);
      const toRaster = roundedBox(bent.mul(half), half, RASTER_CORNER);
      const onRaster = float(1).sub(smoothstep(css.mul(-RASTER_SOFT), pixel, toRaster));
      // Light from the room falls from above.
      const fromAbove = smoothstep(0.5, -0.5, p.y).mul(0.8).add(0.2);

      // While the hold is lost the lines wander sideways, the first lines of each frame most.
      // Worked out once for the pixel's line, for all three guns.
      const heldLine = mod(floor(bent.y.mul(0.5).add(0.5).mul(grid.y)).sub(roll), total);
      const sway = lost.mul(sin(heldLine.mul(0.09).add(time.mul(11))).mul(SWAY).add(exp(heldLine.div(grid.y.mul(-FLAG_LINES))).mul(FLAG)));
      // A beam's profile across its line, `d` lines from its middle, for a signal `e` (the
      // square root of its light): a Gaussian whose top is flattened and sides steepened, as
      // a well-focused tube's beam, spreading as the signal rises.
      const widen = swell.mul(BASS_BEAM).add(1);
      const beam = (d, e) => {
        const x = d.div(mix(BEAM[0], BEAM[1], clamp(e, 0, 1)).mul(widen));
        const x2 = x.mul(x);
        return e.mul(e).mul(exp(x2.mul(x2.mul(SHAPE).add(1 - SHAPE)).mul(-0.5)));
      };
      // A gun's light at picture point `q` (`pick` takes its colour from the feed): the two
      // nearest lines' beams added. The line of the picture a beam draws is slipped by the
      // roll, and blank in the blanking.
      const gun = (q, pick) => {
        const y = q.y.mul(grid.y).sub(0.5).add(field.mul(INTERLACE));
        const j = floor(y);
        const f = y.sub(j);
        const lineAt = (n) => {
          const k = mod(n.sub(roll), total);
          const v = pick(read(vec2(q.x.add(sway), k.add(0.5).div(grid.y))));
          // Alternate fields differ a little in brightness: the interlace's shimmer.
          const shimmer = field.mul(mod(n, 2).mul(2).sub(1)).mul(FLICKER).add(1);
          return max(v, 0).mul(step(k, grid.y.sub(0.5))).mul(shimmer);
        };
        return beam(f, lineAt(j)).add(beam(f.oneMinus(), lineAt(j.add(1))));
      };
      const lit = converge
        ? vec3(gun(bent.mul(1 + CONVERGE).mul(0.5).add(0.5), (c) => c.r), gun(bent.mul(0.5).add(0.5), (c) => c.g), gun(bent.mul(1 - CONVERGE).mul(0.5).add(0.5), (c) => c.b))
        : gun(bent.mul(0.5).add(0.5), (c) => c);

      // The mask, square to the screen's pixels so it never beats against them.
      const dev = floor(at.mul(resolution));
      const column = floor(dev.x.div(stripe));
      const hue = mod(column, 3);
      const phosphor = vec3(step(hue, 0.5), step(0.5, hue).mul(step(hue, 1.5)), step(1.5, hue));
      const triad = floor(column.div(3));
      const period = stripe.mul(SLOT);
      const inSlot = mod(dev.y.add(mod(triad, 2).mul(period.mul(0.5)).floor()), period);
      const broken = step(period.sub(stripe.mul(0.5).ceil()), inSlot).mul(step(1.5, stripe));
      const mask = mix(vec3(MASK_DARK), vec3(1), phosphor).mul(mix(1, SLOT_DARK, broken));

      // One read of the glow and one of the halo serve all the scattered light. On the
      // picture they are read where it is drawn; past its edge, in the glass, the picture
      // mirrored in that edge; on the bezel, the picture mirrored in the glass's edge. All
      // roll with the picture. Half the blanking sits either side of the picture, so away
      // from a roll the light runs on smoothly past its edges, and in a roll it fades into
      // the blanking bar.
      const inGlass = sign(bent).mul(float(1).sub(abs(abs(bent).sub(1))));
      const inBezel = sign(p).mul(opening.sub(abs(abs(p).sub(opening)))).div(half);
      const mirrored = mix(inBezel, inGlass, step(toGlass, 0)).mul(0.5).add(0.5);
      const frameShare = total.div(grid.y);
      const edge = frameShare.sub(1).mul(0.5);
      const point = vec2(mirrored.x, mod(mirrored.y.sub(roll.div(grid.y)).add(edge), frameShare).sub(edge));
      const blanked = exp(max(max(point.y.negate(), point.y.sub(1)), 0).mul(-60));
      const glowAt = readGlow(point).mul(blanked);
      const haloAt = readHalo(point).mul(blanked);
      const past = max(toRaster, 0);
      const scattered = glowAt.mul(GLOW).add(haloAt.mul(HALO)).mul(swell.mul(BASS_GLOW).add(1)).mul(mix(1, LIGHT_HAZE, light));
      const haze = scattered.mul(exp(past.div(-SPILL))).add(glowAt.mul(EDGE_MIRROR).mul(exp(past.div(-EDGE_FADE))).mul(step(pixel, past)));

      // The glass: dark grey where unlit, dimmer towards its edges, shaded where the lip
      // overhangs it, with a thin rim of light where it curves away, and a soft glare.
      const inside = toGlass.negate();
      const dim = float(1).sub(smoothstep(0.4, 1.45, length(bent)).mul(DIM));
      const shade = smoothstep(0, SHADOW[0], inside).mul(SHADOW[1]).add(1 - SHADOW[1]);
      const rimAt = inside.sub(0.0025).div(0.0018);
      const rim = exp(rimAt.mul(rimAt).negate()).mul(RIM).mul(fromAbove);
      const glareAt = p.div(opening).sub(vec2(...GLARE_AT)).div(vec2(...GLARE_SIZE));
      const glare = exp(glareAt.dot(glareAt).negate()).mul(GLARE);
      const picture = lit.mul(mask).mul(GAIN).mul(onRaster).add(haze).mul(dim);
      const glass = vec3(...GLASS).add(picture).mul(shade).add(rim).add(glare);

      // The bezel mirrors the picture's glow, softer and fainter further from the glass.
      // The lip, sloping down to the glass, faces the picture and catches the most.
      const out = max(toGlass, 0);
      // A bright screen lights the bezel less than in proportion, so a light palette's
      // white does not turn it grey.
      const nearer = mix(haloAt, glowAt, exp(out.div(-BEVEL)));
      const reflected = nearer.div(nearer.add(1));
      const onLip = float(1).sub(smoothstep(BEVEL * 0.6, BEVEL, out));
      const reflection = reflected.mul(exp(out.div(-REACH))).mul(mix(REFLECT[1], REFLECT[0], onLip));
      const creaseAt = out.sub(BEVEL).div(0.0014);
      const crease = exp(creaseAt.mul(creaseAt).negate()).mul(CREASE).mul(fromAbove);
      const grain = rand(floor(at.mul(resolution).div(pixelRatio))).sub(0.5).mul(0.003);
      const plastic = vec3(...PLASTIC).mul(onLip.mul(-0.35).add(1)).mul(p.y.mul(-0.6).add(1)).add(grain);
      const bezel = plastic.add(reflection).add(crease);

      const onGlass = float(1).sub(smoothstep(pixel.negate(), pixel, toGlass));
      return mix(bezel, glass, onGlass);
    };

    // The guns read the signal; the scattered light is the signal squared back into light.
    const readFeed = (tex) => (q) => tex.sample(q).rgb;
    const readLight = (tex) => (q) => {
      const e = tex.sample(q).rgb;
      return e.mul(e);
    };
    const output = tube(screen, readFeed(feed), readLight(glowTex), readLight(haloTex), true);

    // A filter after this one sees the tube showing what is behind the ridge alone. Its own
    // feed is made only if a filter does follow.
    let groundRead = null;
    const groundTube = (at) => {
      if (!groundRead) {
        const groundFeed = feedOf(Fn(() => {
          const patch = vec2(1).div(grid);
          let sum = vec3(0);
          rows.forEach((down, j) => {
            sum = sum.add(sqrt(max(ground(uv().add(patch.mul(vec2(0, down)))), vec3(0))).mul(rowWeights[j]));
          });
          return vec4(sum.div(rowTotal), 1);
        })());
        groundRead = { feed: readFeed(groundFeed), light: readLight(groundFeed) };
      }
      return tube(at, groundRead.feed, groundRead.light, groundRead.light, false);
    };

    const dropped = onsetOf('drop');
    let rolling = -1;
    let seenSize = '';
    function frame({ seconds, dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      // The feed is sized to the screen, so a line is LINE CSS pixels tall at any size.
      const ratio = pixelRatio.value;
      const { x: w, y: h } = resolution.value;
      const lines = Math.max(48, Math.round(((1 - 2 * (BEZEL + MARGIN)) * h) / (LINE * ratio)));
      const columns = Math.max(64, Math.round((w - 2 * (BEZEL + MARGIN) * h) / (COLUMN * ratio)));
      const key = `${columns}x${lines}`;
      if (key !== seenSize) {
        seenSize = key;
        grid.value.set(columns, lines);
        total.value = lines + Math.round(lines * BLANK);
        for (const target of sized) target.setSize(columns, lines);
      }
      stripe.value = Math.max(1, Math.round(ratio));
      field.value = still ? 0 : (Math.floor(seconds * 60) % 2) * 2 - 1;
      const bass = s.bass?.value ?? 0;
      swell.value += (bass - swell.value) * (1 - Math.exp(-dt / (bass > swell.value ? SWELL[0] : SWELL[1])));

      // With less motion asked for, the hold never slips.
      if (dropped(s) && !still && rolling < 0) rolling = 0;
      if (rolling >= 0) {
        rolling += dt;
        const t = Math.min(rolling / ROLL_SECONDS, 1);
        const eased = t * t * (3 - 2 * t);
        // Whole lines, so the scanlines stay put while the picture slides through them.
        roll.value = Math.floor(eased * total.value) % total.value;
        lost.value = Math.sin(Math.PI * t);
        if (t >= 1 || still) {
          rolling = -1;
          roll.value = 0;
          lost.value = 0;
        }
      }
    }

    return {
      output: handOn(vec4(output, 1), groundTube),
      frame,
      dispose: () => {
        for (const node of made) node.dispose();
      },
    };
  },
};
