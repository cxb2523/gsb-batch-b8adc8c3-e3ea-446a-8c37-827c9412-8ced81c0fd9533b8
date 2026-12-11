// A vector monitor, as arcade cabinets that drew their pictures in lines had: black glass
// whatever the palette, the ridge's lines redrawn by the beam as a hot white core in a glow
// of their own colour, brightest where strongest, each moving line leaving a slow phosphor
// fade, and an old game's scores burnt faintly into the glass. A beat makes the deflection
// overshoot, so the picture rings a hair out of place; the bass swells the glow.
import { CanvasTexture, LinearFilter, NoColorSpace, Vector2 } from 'three/webgpu';
import { exp, float, max, mix, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { feedback } from '../lib/filter-feedback.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { fullHueOf, onsetOf, standoutOf } from '../lib/filter-kit.js';

// The phosphor's afterglow: the seconds a trail takes to fall to about a third, and how
// bright a trail starts against the beam that lays it down.
const PERSIST = 0.12;
const AFTERGLOW = 0.3;
// The core of the beam: its strength (above 1 is brighter than white), and how white it runs
// where a line is drawn at full strength; fainter edges keep more of the line's colour.
const CORE = 1.5;
const CORE_WHITE = 0.75;
// The trail, kept at half size, and the glow, its blur at a quarter: their strengths, and
// how much more the bass swells the glow.
const TRAIL = 0.35;
const GLOW = 0.4;
const BASS_GLOW = 1;
// Easing for the bass, in seconds: how fast the glow swells and how slowly it settles.
const SWELL = [0.06, 0.3];
// The overshoot on a beat: how far the picture swings (CSS pixels) and by how much it
// grows (a share), how fast it rings (Hz), and the seconds it takes to settle to a third.
const SWING = 2.5;
const BREATHE = 0.003;
const RING = 13;
const SETTLE = 0.11;
// The glass: its black (linear colour), a soft glare of a light in the room (strength,
// place and size as shares of the screen's height from its middle), and how much it dims
// towards its corners.
const GLASS = [0.0016, 0.0018, 0.0022];
const GLARE = 0.006;
const GLARE_AT = [-0.42, -0.3];
const GLARE_SIZE = [0.42, 0.22];
const DIM = 0.35;
// The burn-in: two scores, their digits DIGIT_HEIGHT of the screen's height tall, MARGIN in
// from the top corners (shares of the height), as faint as BURN in a dull burnt colour.
const SCORES = ['04270', '12980'];
const DIGIT_HEIGHT = 0.042;
const MARGIN = [0.075, 0.06];
const BURN = 0.01;
const BURN_TINT = [1, 0.78, 0.55];

// A digit's strokes, as on a seven-segment display: which of the segments top, upper
// right, lower right, bottom, lower left, upper left and middle it lights.
const SEGMENTS = [[[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 1], [1, 2]], [[0, 2], [1, 2]], [[0, 1], [0, 2]], [[0, 0], [0, 1]], [[0, 1], [1, 1]]];
const DIGITS = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011'];

// The burn-in's canvas: a row of it this many pixels tall for each score, its digits this
// many pixels tall, and this many apart.
const ROW = 64;
const DIGIT_TALL = 44;
const ADVANCE = 40;

// The scores drawn as the beam would draw them, one to a row of a canvas: the pattern burnt
// into the glass. Returns the canvas and the width of a row over its height.
function burnSheet() {
  const height = ROW;
  const digit = DIGIT_TALL / 2;
  const width = SCORES[0].length * ADVANCE;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height * SCORES.length;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  SCORES.forEach((score, row) => {
    [...score].forEach((character, i) => {
      const x = i * ADVANCE + (ADVANCE - digit) / 2;
      const y = row * height + (height - DIGIT_TALL) / 2;
      ctx.beginPath();
      [...DIGITS[Number(character)]].forEach((on, s) => {
        if (on !== '1') return;
        const [[x0, y0], [x1, y1]] = SEGMENTS[s];
        ctx.moveTo(x + x0 * digit, y + y0 * digit);
        ctx.lineTo(x + x1 * digit, y + y1 * digit);
      });
      // A wide faint stroke under a narrower bright one, as burnt phosphor spreads.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.stroke();
    });
  });
  return { canvas, shape: width / height };
}

export default {
  name: 'vector',
  // It is made of the ridge's lines alone, and a scene has none to give it.
  scene: false,
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops } = context;
    const standout = standoutOf(background, stops);
    const fullHue = fullHueOf(background, stops);
    const ground = groundOf(context);

    // Set each frame: how far the overshoot has carried the picture (uv) and grown it, the
    // share of a trail left after this frame, and the eased bass.
    const swing = uniform(new Vector2());
    const breathe = uniform(0);
    const fade = uniform(0.95);
    const swell = uniform(0);

    // Where the beam draws the picture's point `at` while the deflection rings.
    const deflected = (at) => at.sub(0.5).div(breathe.add(1)).add(0.5).sub(swing);
    // The beam at screen point `at`: the line's own colour brought to full brightness (white
    // where it has none, as black lines on a light palette), and how strongly it is drawn.
    const beamOf = (at) => {
      const from = deflected(at);
      const c = colour.sample(from).rgb;
      const behind = ground(from);
      const hue = fullHue(c, behind);
      const top = max(max(hue.r, hue.g), hue.b);
      const lit = mix(vec3(1), hue.div(top.max(1e-3)), smoothstep(0.04, 0.12, top));
      return { lit, strength: standout(c, behind) };
    };

    // The phosphor: each frame the beam's fresh light, or what is left of the old where that
    // is brighter, kept at half size since it is soft.
    const memory = feedback(({ previous, uv: at, fresh }) => {
      const { lit, strength } = beamOf(at);
      const kept = previous.sample(at).rgb.mul(fade).mul(fresh.oneMinus());
      return vec4(max(lit.mul(strength.mul(AFTERGLOW)), kept), 1);
    }, { scale: 0.5 });
    const glow = gaussianBlur(memory.getTextureNode(), vec2(1, 1), 2, { resolutionScale: 0.5 });

    // The glass, unlit: near black, dimming towards its corners, under a faint glare and the
    // burnt-in scores.
    const { canvas, shape } = burnSheet();
    const sheet = new CanvasTexture(canvas);
    sheet.colorSpace = NoColorSpace;
    sheet.generateMipmaps = false;
    sheet.minFilter = LinearFilter;
    sheet.magFilter = LinearFilter;
    sheet.flipY = false;
    const burnt = texture(sheet);
    const aspect = resolution.x.div(resolution.y);
    const glass = (at) => {
      const p = at.sub(0.5).mul(vec2(aspect, 1));
      const dim = float(1).sub(smoothstep(0.35, 0.95, p.length()).mul(DIM));
      const glareAt = p.sub(vec2(...GLARE_AT)).div(vec2(...GLARE_SIZE));
      const glare = exp(glareAt.dot(glareAt).negate()).mul(GLARE);
      // The scores sit in blocks at the top corners, the left one in the canvas's first row.
      const rowHeight = (DIGIT_HEIGHT * ROW) / DIGIT_TALL;
      const block = vec2(float(rowHeight * shape).div(aspect), rowHeight);
      const right = step(0.5, at.x);
      const corner = mix(vec2(float(MARGIN[0]).div(aspect), MARGIN[1]), vec2(float(1).sub(float(MARGIN[0]).div(aspect)).sub(block.x), MARGIN[1]), right);
      const local = at.sub(corner).div(block);
      const inside = step(0, local.x).mul(step(local.x, 1)).mul(step(0, local.y)).mul(step(local.y, 1));
      const burn = burnt.sample(vec2(local.x, local.y.add(right).div(SCORES.length))).r.mul(inside);
      return vec3(...GLASS).add(vec3(...BURN_TINT).mul(burn.mul(BURN))).mul(dim).add(glare);
    };

    // The beam's core, drawn sharp from the live picture over the soft trail and its glow.
    const { lit, strength } = beamOf(uv);
    const core = mix(lit, vec3(1), strength.mul(strength).mul(CORE_WHITE)).mul(strength.mul(CORE));
    const trail = memory.getTextureNode().sample(uv).rgb;
    const haze = glow.getTextureNode().sample(uv).rgb;
    const beams = trail.mul(TRAIL).add(haze.mul(swell.mul(BASS_GLOW).add(1).mul(GLOW))).add(core);
    // A filter after this one sees the glass alone behind the ridge.
    const output = handOn(vec4(glass(uv).add(beams), 1), glass);

    const beaten = onsetOf('beat');
    let since = SETTLE * 30;
    let angle = 0;
    function frame({ dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      fade.value = Math.exp(-dt / PERSIST);
      const bass = s.bass?.value ?? 0;
      swell.value += (bass - swell.value) * (1 - Math.exp(-dt / (bass > swell.value ? SWELL[0] : SWELL[1])));
      // With less motion asked for, the deflection holds steady.
      if (beaten(s) && !still) {
        since = 0;
        angle = (Math.random() - 0.5) * 0.8;
      }
      since += dt;
      // Settled for good after a few dozen of its own times, and never a number that is not one.
      const ring = still || since > SETTLE * 30 ? 0 : Math.exp(-since / SETTLE) * Math.sin(2 * Math.PI * RING * since);
      const reach = (SWING * pixelRatio.value) / Math.max(1, resolution.value.y);
      swing.value.set((reach * Math.cos(angle) * ring * resolution.value.y) / Math.max(1, resolution.value.x), reach * Math.sin(angle) * ring);
      breathe.value = BREATHE * ring;
    }

    return {
      output,
      frame,
      dispose: () => {
        memory.dispose();
        glow.dispose();
        sheet.dispose();
      },
    };
  },
};
