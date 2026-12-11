// The picture as a body-worn camera records it: a very wide lens that swells the middle,
// splits colours towards its edges and crowds them into dark corners; a small sensor that
// burns bright lines out to white and lets them glow into what is round them; washed
// colour over lifted blacks, sharpening halos round every line and a cheap encoder's
// blocks and shimmering mosquito noise, under the camera's own stamp of the time, its
// maker's name and its maker's badge. The auto-exposure hunts after the bass; each beat is
// a footstep, and a hit jolts the camera, the rolling shutter skewing the picture as it
// swings and the encoder breaking into blocks as it struggles to keep up.
import { HalfFloatType, Vector2 } from 'three/webgpu';
import { Fn, Loop, clamp, cos, float, floor, fract, int, ivec2, length, max, min, mix, rand, rtt, smoothstep, tan, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { createBadge } from '../lib/filter-bodycam-badge.js';
import { createLettering } from '../lib/filter-lettering.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf } from '../lib/filter-kit.js';

// The lens: how far off its axis (radians) the screen's longer edges look (its side edges
// on a landscape screen, its top and bottom on a portrait one). The picture is redrawn as
// an equidistant fisheye would see it, so the middle swells, straight lines bow outwards,
// and the corners reach past the edge of the picture into the dark.
const HALF_ANGLE = 1.05;
// The corners darken from this share of the way out from the middle (1 at a corner), to
// this much dark, along a curve this steep.
const DARK_FROM = 0.28;
const DARKEST = 0.95;
const DARK_CURVE = 1.4;
// Towards the edge of the picture the lens's view fades out over this share of it, so where
// the corners reach past the picture they sink into the dark instead of being cut off.
const RIM = 0.08;
// The lens draws red a little larger than green and blue a little smaller: by FRINGE of
// how far a point of the picture is from the lens's middle, so the colours part towards
// the edges.
const FRINGE = 0.007;
// The sensor burns out: it is given HOT times the light it can hold, and a colour past
// what it can hold washes out to white, wholly so at WHITE_AT times as much.
const HOT = 1.45;
const WHITE_AT = 2.4;
// Halation: whatever is brighter than the ground behind it glows into what is round it,
// GLARE strong. The glow is worked out on a small copy of the picture, a texel of it about
// GLARE_TEXEL CSS pixels, blurred GLARE_SOFT wide.
const GLARE = 1.2;
const GLARE_TEXEL = 3;
const GLARE_SOFT = 4;
// The camera's own processing, in display values: highlights clipped as its sensor
// saturates, blacks lifted to LIFT, colour kept at SATURATION, and a faint green cast in the
// shadows, as cheap sensors have in poor light.
const LIFT = 0.09;
const SATURATION = 0.58;
const CAST = [-0.014, 0.012, 0.002];
// Sharpening: each point's brightness pushed away from the average of four taps HALO CSS
// pixels round it, by SHARPEN, which leaves a dark ring beside every bright line.
const SHARPEN = 1.6;
const HALO = 1.6;
// Sensor grain, in cells this many CSS pixels square, at this strength.
const GRAIN = 2;
const GRAIN_AMOUNT = 0.06;
// The encoder works in squares BLOCK CSS pixels on a side, each read with BLOCK_TAPS by
// BLOCK_TAPS taps on a quarter-size copy of the picture. A block whose brightness spans
// less than BUSY[0] is smooth, more than BUSY[1] busy. A smooth block keeps FLAT_KEEP of its
// detail around its average, which is rounded to LEVELS steps, so gradients turn into a
// patchwork of flat squares; a busy one keeps BUSY_KEEP, so a faint square of its average
// shows round every line, and shimmers with MOSQUITO of its own contrast. The sensor's
// noise survives the encoder as a flicker of whole blocks, BLOCK_NOISE strong.
const BLOCK = 8;
const BLOCK_TAPS = 4;
const BUSY = [0.03, 0.3];
const FLAT_KEEP = 0.25;
const BUSY_KEEP = 0.72;
const LEVELS = 44;
const MOSQUITO = 0.2;
const BLOCK_NOISE = 0.009;
// The encoder's pictures change this many times a second.
const CODED_RATE = 30;
// Auto-exposure: the bass lights the scene up by as much as AE_SCENE, swelling over
// AE_RISE seconds, and the camera's gain chases the light back to its own level after a
// lag: a spring at AE_HZ, damped by AE_DAMPING (under 1, so it overshoots and hunts, the
// picture dipping darker before it settles). With less motion asked for the swell is
// halved and the gain eases back without overshooting. A light background is a bright
// scene, which it meters down by AE_LIGHT.
const AE_SCENE = 0.45;
const AE_RISE = 0.1;
const AE_LIGHT = 0.68;
const AE_HZ = 0.9;
const AE_DAMPING = 0.28;
// A hit jolts the camera, at most once every JOLT_GAP seconds: its aim springs back at
// SHAKE_HZ, damped by SHAKE_DAMPING, from a kick of up to KICK screen widths a second, the
// hardest hits kicking hardest. The sensor reads its rows over READOUT seconds, top to
// bottom, so a swing skews the picture. Each beat is a footstep, a smaller kick downwards.
const JOLT_GAP = 0.4;
const SHAKE_HZ = 4.2;
const SHAKE_DAMPING = 0.3;
const KICK = 0.34;
const STEP = 0.1;
const READOUT = 0.08;
// A jolt starves the encoder for a while (seconds), so the blocks show hardest just after
// it; so does busy music, by FLUX_STARVE of its flux. A starved block keeps STARVED_KEEP
// less of its detail.
const STARVE_SECONDS = 0.45;
const FLUX_STARVE = 0.4;
const STARVED_KEEP = 0.35;

// The camera's maker, model and serial number.
const MAKER = 'RASPSOFT RS4 SN 0418K';
// The stamp's top right corner, as shares of the screen, with the maker's badge in it:
// a square as tall as the stamp's two lines, in the palette's brightest line colour, the
// stamp set GAP of the badge's side to its left. The berry is cut out of it in the dark of
// DARK (display value), or in the light of PALE where the square itself is darker than
// DIM (linear light).
const CORNER = [0.975, 0.035];
const GAP = 0.2;
const DARK = 0.06;
const PALE = 0.94;
const DIM = 0.16;

export default {
  name: 'bodycam',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, stops } = context;
    const ground = groundOf(context);
    // The badge's side in device pixels, once the lettering knows its own size.
    let badgeSide = null;
    const osd = createLettering(context, {
      stamp: { columns: 21, rows: 2, at: () => vec2(...CORNER).sub(vec2(badgeSide.mul(1 + GAP).div(resolution.x), 0)), align: [1, 0], justify: 'right' },
    }, { cap: 0.022 });
    badgeSide = osd.scale.mul(osd.line * 2);
    const badge = createBadge();

    // Set each frame: the exposure (the light on the scene times the camera's gain), where
    // the jolts have thrown the camera's aim (shares of the picture) and how fast it is
    // swinging (shares a second), how starved the encoder is, and the dice for the grain and
    // the encoder's noise, thrown afresh with each coded picture as small numbers (under
    // 64), so the noise keeps its fineness however long the page runs.
    const exposure = uniform(1);
    const aim = uniform(new Vector2());
    const swing = uniform(new Vector2());
    const starve = uniform(0);
    const dice = uniform(new Vector2());

    const aspect = resolution.x.div(resolution.y);
    const square = vec2(aspect, 1);
    // The lens's reach is set by the screen's longer half; the corners lie a half diagonal out.
    const side = max(aspect, 1).mul(0.5);
    const corner = length(square.mul(0.5));
    const tanEdge = Math.tan(HALF_ANGLE);

    // From a point on the sensor (0 to 1 from the top left) to the point of the picture the
    // lens shows there, and how much the lens shrinks the picture round that point. Each row
    // is read a little later than the one above it, so it sees the camera's aim a little
    // further on along its swing.
    const lensOf = (at) => {
      const q = at.sub(0.5).mul(square);
      const r = length(q).max(1e-5);
      const angle = min(r.div(side).mul(HALF_ANGLE), 1.5);
      const shrink = tan(angle).div(tanEdge).mul(side).div(r);
      const seen = q.mul(shrink).div(square).add(0.5);
      return { at: seen.add(aim).add(swing.mul(READOUT).mul(at.y.sub(0.5))), shrink, out: seen.sub(0.5) };
    };
    // The dark corners, and the part of the lens's view past the picture's edge.
    const falloff = (at) => {
      const out = length(at.sub(0.5).mul(square)).div(corner);
      return float(1).sub(smoothstep(DARK_FROM, 1.02, out).pow(DARK_CURVE).mul(DARKEST));
    };
    const onPicture = (p) => {
      const room = min(min(p.x, float(1).sub(p.x)), min(p.y, float(1).sub(p.y)));
      return smoothstep(0, RIM, room);
    };

    // Linear light to display values and back by a square root and a square: near enough
    // the screen's own curve for a camera's rough processing, and cheaper.
    const shown = (rgb) => rgb.max(0).sqrt();
    const unshown = (rgb) => rgb.mul(rgb);
    // The camera's processing of the light that reaches it, to display values; and the
    // brightness alone, for sharpening.
    const develop = (rgb) => {
      const hot = rgb.mul(exposure.mul(HOT));
      const peak = max(max(hot.r, hot.g), hot.b);
      const burnt = mix(hot, vec3(peak), smoothstep(1, WHITE_AT, peak));
      const lifted = shown(burnt).min(1).mul(1 - LIFT).add(LIFT);
      const grey = luma(lifted);
      return mix(vec3(grey), lifted, SATURATION).add(vec3(...CAST).mul(float(1).sub(grey)));
    };
    const brightness = (rgb) => luma(rgb).mul(exposure.mul(HOT)).max(0).sqrt().min(1).mul(1 - LIFT).add(LIFT);

    // What the encoder sees of each block: its average colour, and how far its brightness
    // spans. Worked out in two steps, as the encoder's own work is, so neither step has
    // many taps to wait on: first the picture at a quarter of its size, each pixel the
    // average of the four by four under it and how far their brightness spans (as display
    // values, near enough); then one texel a block, from taps on that.
    const quarter = rtt(Fn(() => {
      const pixel = vec2(1).div(resolution);
      const taps = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => colour.sample(uv().add(pixel.mul(vec2(x, y)))).rgb);
      const shown = taps.map((c) => luma(c).max(0).sqrt());
      const lo = shown.reduce((a, b) => min(a, b));
      const hi = shown.reduce((a, b) => max(a, b));
      return vec4(taps.reduce((a, b) => a.add(b)).mul(0.25), hi.sub(lo));
    })(), null, null, { type: HalfFloatType, resolutionScale: 0.25, depthBuffer: false });
    // The glow: what stands brighter than the ground, on a smaller copy still, each texel
    // of it four taps on the quarter-size one, blurred.
    const bright = rtt(Fn(() => {
      const apart = vec2(4).div(resolution);
      let sum = vec3(0);
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) sum = sum.add(quarter.sample(uv().add(apart.mul(vec2(x, y)))).rgb);
      return vec4(max(sum.mul(0.25).sub(ground(uv())), vec3(0)), 1);
    })(), null, null, { type: HalfFloatType, resolutionScale: 0.25, depthBuffer: false });
    const glow = gaussianBlur(bright, 1, GLARE_SOFT);
    const glare = (p) => glow.getTextureNode().sample(p).rgb.mul(GLARE);
    // A block is small enough that the lens bends it all alike, so its taps are laid out
    // round the point of the picture its middle sees, as far apart as the lens has shrunk
    // them, and only what they add up to is put through the camera.
    const blockPx = uniform(1);
    const grid = uniform(new Vector2(1, 1));
    const blocks = rtt(Fn(() => {
      const middle = floor(uv().mul(grid)).add(0.5).mul(blockPx).div(resolution);
      const { at: p, shrink } = lensOf(middle);
      const apart = blockPx.div(BLOCK_TAPS).div(resolution).mul(shrink);
      const sum = vec3(0).toVar();
      const lo = float(1e4).toVar();
      const hi = float(0).toVar();
      const spread = float(0).toVar();
      Loop({ start: int(0), end: int(BLOCK_TAPS), name: 'i' }, ({ i }) => {
        Loop({ start: int(0), end: int(BLOCK_TAPS), name: 'j' }, ({ j }) => {
          const t = quarter.sample(p.add(vec2(float(i), float(j)).add(0.5 - BLOCK_TAPS / 2).mul(apart)));
          const y = luma(t.rgb).max(0).sqrt();
          sum.addAssign(t.rgb);
          lo.assign(min(lo, y));
          hi.assign(max(hi, y));
          spread.assign(max(spread, t.a));
        });
      });
      // The span, from the display values' square-root guess, as the exposure scales it.
      const span = max(hi.sub(lo), spread).mul(exposure.sqrt()).mul(onPicture(p));
      return vec4(develop(sum.div(BLOCK_TAPS * BLOCK_TAPS).add(glare(p)).mul(onPicture(p))), span);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });

    const halo = pixelRatio.mul(HALO).div(resolution);

    // The camera recording a picture read by `read(point)`, at screen point `at`, in linear
    // colour, sharpened. With `encoded`, the lens's fringes and the glow, the grain, the
    // encoder and the stamp too.
    const record = (read, at, encoded) => {
      const { at: p, shrink, out } = lensOf(at);
      const seen = onPicture(p);
      const split = out.mul(FRINGE);
      const veil = encoded ? glare(p) : vec3(0);
      const light = (encoded ? vec3(read(p.add(split)).r, read(p).g, read(p.sub(split)).b) : read(p)).add(veil).mul(seen);
      const middle = develop(light);
      // The four taps round it are so close that the lens bends them all alike: they sit
      // round the same point of the picture, as far apart as the lens has shrunk them.
      const near = halo.mul(shrink);
      const around = read(p.add(near.mul(vec2(-1, -1)))).add(read(p.add(near.mul(vec2(1, -1))))).add(read(p.add(near.mul(vec2(-1, 1))))).add(read(p.add(near))).mul(0.25).add(veil).mul(seen);
      let c = middle.add(brightness(light).sub(brightness(around)).mul(SHARPEN));
      if (!encoded) return unshown(clamp(c.mul(falloff(at)), 0, 1));
      // Grain, before the encoder has its way with it.
      const px = at.mul(resolution);
      const grain = rand(floor(px.div(pixelRatio.mul(GRAIN))).add(dice)).sub(0.5).mul(GRAIN_AMOUNT);
      c = c.add(grain);

      // The encoder: each block's average kept (rounded), and as much of its detail as its
      // business earns, less while it is starved.
      const block = floor(px.div(blockPx));
      const stat = blocks.load(ivec2(block));
      const busy = smoothstep(BUSY[0], BUSY[1], stat.a);
      const keep = mix(FLAT_KEEP, BUSY_KEEP, busy).mul(float(1).sub(starve.mul(STARVED_KEEP)));
      const seed = block.add(dice.yx);
      const flicker = rand(seed.add(11.7)).sub(0.5).mul(BLOCK_NOISE);
      const dc = floor(stat.rgb.add(flicker).mul(LEVELS).add(0.5)).div(LEVELS);
      c = dc.add(c.sub(stat.rgb).mul(keep));
      // Mosquito noise: in busy blocks, a ripple of two of the encoder's own patterns,
      // chosen afresh each coded picture, as much as the block's contrast.
      const cell = floor(fract(px.div(blockPx)).mul(8));
      const ripple = (k) => {
        // One throw of the dice gives a pattern's two frequencies and its sign.
        const r = rand(seed.add(k));
        const u = floor(r.mul(4)).add(1);
        const v = floor(fract(r.mul(13.7)).mul(4)).add(1);
        const wave = cos(cell.x.mul(2).add(1).mul(u).mul(Math.PI / 16)).mul(cos(cell.y.mul(2).add(1).mul(v).mul(Math.PI / 16)));
        return wave.mul(fract(r.mul(71.3)).sub(0.5).mul(2));
      };
      const mosquito = ripple(3.1).add(ripple(7.3)).mul(stat.a).mul(busy).mul(starve.add(1)).mul(MOSQUITO);
      c = c.add(mosquito);
      c = clamp(c.mul(falloff(at)), 0, 1);

      // The stamp goes on after the lens, straight and sharp.
      const ink = osd.at(at);
      c = mix(c, ink.rgb, ink.a);
      // The badge beside it, in the palette's brightest line colour.
      const lumas = stops.map((stop) => luma(stop));
      const fill = lumas[0].greaterThan(lumas[1])
        .select(lumas[0].greaterThan(lumas[2]).select(stops[0], stops[2]), lumas[1].greaterThan(lumas[2]).select(stops[1], stops[2]));
      const cut = vec3(luma(fill).lessThan(DIM).select(float(PALE), float(DARK)));
      const origin = floor(vec2(...CORNER).mul(resolution)).sub(vec2(badgeSide, 0));
      const mark = badge.at(px.sub(origin).div(badgeSide), shown(fill), cut, vec3(0.024));
      c = mix(c, mark.rgb, mark.a);
      return unshown(c);
    };

    const output = handOn(vec4(record((p) => colour.sample(p).rgb, screen, true), 1), (at) => record(ground, at, false));

    // Keeps the encoder's blocks, and the glow's texels, matched to the canvas.
    let seen = '';
    function fitBlocks() {
      bright.setResolutionScale(Math.min(0.25, 1 / (GLARE_TEXEL * Math.max(pixelRatio.value, 1e-3))));
      const px = BLOCK * pixelRatio.value;
      const across = Math.max(1, Math.ceil(resolution.value.x / px));
      const down = Math.max(1, Math.ceil(resolution.value.y / px));
      const key = `${across}x${down}@${px}`;
      if (key === seen) return;
      seen = key;
      blockPx.value = px;
      grid.value.set(across, down);
      blocks.setSize(across, down);
    }

    const hit = onsetOf('hit');
    const beat = onsetOf('beat');
    let lit = 0;
    let gain = 1;
    let gainSpeed = 0;
    let x = 0;
    let y = 0;
    let vx = 0;
    let vy = 0;
    let starved = 0;
    let sinceJolt = Infinity;
    let stamped = '';
    let codedNo = -1;
    const aeW = 2 * Math.PI * AE_HZ;
    const shakeW = 2 * Math.PI * SHAKE_HZ;

    function frame({ dt, seconds, shared }) {
      fitBlocks();
      // Fresh dice for each of the encoder's pictures.
      const nowCoded = Math.floor(seconds * CODED_RATE);
      if (nowCoded !== codedNo) {
        codedNo = nowCoded;
        dice.value.set(Math.random() * 64, Math.random() * 64);
      }
      const s = shared.signals;
      const calm = (shared.still?.value ?? 0) > 0.5;
      // The light the bass throws on the scene, and the gain that would bring it back.
      lit += ((s.bass?.value ?? 0) - lit) * (1 - Math.exp(-dt / AE_RISE));
      const scene = 1 + AE_SCENE * lit * (calm ? 0.5 : 1);
      const goal = (1 - AE_LIGHT * (shared.light?.value ?? 0)) / scene;
      const hitNow = hit(s);
      const beatNow = beat(s);
      sinceJolt += dt;
      if (!calm && hitNow && sinceJolt >= JOLT_GAP) {
        sinceJolt = 0;
        // A firing lifts the signal to between 0.6 and 1, by how hard it hit; the softest
        // kick a third as hard as the hardest.
        const strength = 0.35 + 0.65 * Math.min(Math.max(((s.hit?.value ?? 0.6) - 0.6) / 0.4, 0), 1);
        vx += (Math.random() < 0.5 ? -1 : 1) * KICK * strength;
        vy += (Math.random() - 0.5) * KICK * 0.5 * strength;
        starved = Math.max(starved, strength);
      }
      if (!calm && beatNow) vy += STEP * KICK;
      if (calm) {
        vx = 0;
        vy = 0;
      }
      // Springs, in small steps so a long frame cannot throw them.
      const steps = Math.max(1, Math.ceil(dt * 240));
      const h = dt / steps;
      const damping = calm ? 1 : AE_DAMPING;
      for (let i = 0; i < steps; i++) {
        gainSpeed += (aeW * aeW * (goal - gain) - 2 * damping * aeW * gainSpeed) * h;
        gain += gainSpeed * h;
        vx += (-shakeW * shakeW * x - 2 * SHAKE_DAMPING * shakeW * vx) * h;
        vy += (-shakeW * shakeW * y - 2 * SHAKE_DAMPING * shakeW * vy) * h;
        x += vx * h;
        y += vy * h;
      }
      if (calm) {
        x *= Math.exp(-dt / 0.2);
        y *= Math.exp(-dt / 0.2);
      }
      exposure.value = Math.min(Math.max(scene * gain, 0.4), 1.8);
      aim.value.set(x, y);
      swing.value.set(vx, vy);
      starved *= Math.exp(-dt / STARVE_SECONDS);
      starve.value = calm ? 0 : Math.min(1, starved + FLUX_STARVE * (s.flux?.value ?? 0));

      // The stamp: the time as the world reckons it, to the second.
      const now = new Date();
      const iso = `${now.toISOString().slice(0, 19)}Z`;
      if (iso === stamped) return;
      stamped = iso;
      osd.clear();
      osd.write('stamp', 0, iso);
      osd.write('stamp', 1, MAKER);
      osd.update();
    }

    return {
      output,
      frame,
      dispose: () => {
        quarter.dispose();
        blocks.dispose();
        bright.dispose();
        glow.dispose();
        badge.dispose();
        osd.dispose();
      },
    };
  },
};
