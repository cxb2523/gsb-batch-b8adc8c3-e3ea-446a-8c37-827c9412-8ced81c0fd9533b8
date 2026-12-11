// The frame of a bank of chart recorders, as a command centre's screen shows it in an old
// anime: tall bars of slowly turning colour between dark lanes, a label standing up beside
// each bar on a red hairline across the whole screen, numbered above and below, and a close
// ruler down the first lane. The bars' colours drift up the screen as the music plays.
// Made for the `traces` line, whose traces run up the lanes (the layout is in
// lib/channels.js).
import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three/webgpu';
import { float, fract, mix, smoothstep, step, texture } from 'three/tsl';
import { rampN } from '../lib/colour.js';
import { ACROSS, BANDS, BAR, HAIRLINE, LABEL_AT, LOW_NUMBERS, NUMBER_AT } from '../lib/channels.js';

// The canvas is drawn with at most this many of its pixels to a CSS pixel.
const FINEST = 2;

// The bars' colours, a cycle from the top of the screen down: the screen shows SPAN of the
// cycle at once, it drifts up DRIFT of a cycle for each second of the music's clock, and the
// bars darken into the ground from FADE_FROM of the height down to its bottom.
const CYCLE = ['#d0621a', '#c99a22', '#62a226', '#2f7c2a', '#6b6a2c', '#545c72', '#3a3ea6', '#272a78', '#5e1030', '#d0621a'];
const SPAN = 0.42;
const DRIFT = 0.012;
const FADE_FROM = 0.7;
// How strongly the bars show: on a dark ground, and over a light one, where they are
// lighter tints of the same cycle.
const BARS_DARK = 0.5;
const BARS_LIGHT = 0.5;

// The ruler, down the first lane: its spine's place across that lane (a share of a
// channel's width), its ticks TICK_STEP of the height apart, in a run of four (long,
// short, middling, short) reaching these shares of the height from the spine.
const SPINE_AT = BAR + 0.23;
const TICK_STEP = 0.0121;
const TICKS = [0.05, 0.016, 0.028, 0.016];
// The width of the ruler's lines and of the hairline, as shares of the height.
const STROKE = 0.0036;
const HAIR = 0.0034;
// The lettering: the labels' and the numbers' capitals' height, as shares of the height,
// and how far the labels are squeezed along their length.
const LABEL_CAP = 0.027;
const NUMBER_CAP = 0.026;
const SQUEEZE = 0.86;
// The labels end this far above the hairline, and the high numbers stand this far under it.
const LABEL_LIFT = 0.012;
const NUMBER_DROP = 0.034;

const CONDENSED = '"DIN Condensed", "Helvetica Neue Condensed", "Arial Narrow", Bahnschrift, sans-serif';

// The bank's lit orange, and its red hairline, on a dark ground and on a light one.
const INKS = {
  dark: { ink: '#ff8a1e', glow: 'rgba(255, 90, 10, 0.85)', hair: '#ff3438', hairGlow: 'rgba(255, 20, 30, 0.9)' },
  light: { ink: '#b54400', glow: 'rgba(210, 70, 0, 0.2)', hair: '#c4101c', hairGlow: 'rgba(210, 16, 24, 0.22)' },
};

const two = (n) => String(n).padStart(2, '0');

export default {
  name: 'channels',
  build: ({ uv, background, light, resolution, pixelRatio, signals }) => {
    const ink = light.value > 0.5 ? INKS.light : INKS.dark;

    // The lettering, rulers and hairline on a clear canvas, laid over the bars.
    const lettering = document.createElement('canvas');
    const sheetOf = (canvas) => {
      const made = new CanvasTexture(canvas);
      made.colorSpace = SRGBColorSpace;
      made.generateMipmaps = false;
      made.minFilter = LinearFilter;
      made.magFilter = LinearFilter;
      return made;
    };
    let sheet = sheetOf(lettering);
    const letters = texture(sheet, uv);

    // The bars: which channel's width a point is in, how far across it, and how far down
    // the screen, then the cycle's colour there.
    const across = uv.x.mul(ACROSS);
    const inBar = step(fract(across), float(BAR));
    const down = uv.y.oneMinus();
    const turned = fract(down.mul(SPAN).add(signals.clock.mul(DRIFT)));
    const fade = float(1).sub(smoothstep(FADE_FROM, 1, down));
    const tone = rampN(CYCLE, turned);
    const lit = mix(tone.mul(BARS_DARK), mix(background, tone, BARS_LIGHT), light);
    const bars = mix(background, lit, inBar.mul(fade));
    const colour = mix(bars, letters.rgb, letters.a);

    let W = 0;
    let H = 0;
    function fit() {
      const ratio = pixelRatio.value || 1;
      const scale = Math.min(ratio, FINEST);
      const wide = Math.max(2, Math.round((resolution.value.x / ratio) * scale));
      const high = Math.max(2, Math.round((resolution.value.y / ratio) * scale));
      if (lettering.width === wide && lettering.height === high) return false;
      // A texture keeps the size it was first drawn at, so a new size needs a new one.
      sheet.dispose();
      lettering.width = wide;
      lettering.height = high;
      W = wide;
      H = high;
      sheet = sheetOf(lettering);
      letters.value = sheet;
      return true;
    }

    // Draws with a glow under it: `paint()` is called twice, once with the glow's shadow and
    // once crisp on top.
    const glowing = (ctx, colour, glow, blur, paint) => {
      ctx.save();
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.shadowColor = glow;
      ctx.shadowBlur = blur;
      paint();
      ctx.shadowBlur = 0;
      paint();
      ctx.restore();
    };

    function draw() {
      const ctx = lettering.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      const lane = W / ACROSS;
      const line = Math.max(1, STROKE * H);

      // The hairline, right across.
      glowing(ctx, ink.hair, ink.hairGlow, H * 0.01, () => {
        ctx.fillRect(0, (HAIRLINE - HAIR / 2) * H, W, Math.max(1, HAIR * H));
      });

      // The ruler down the first lane: a spine with ticks reaching back from it.
      glowing(ctx, ink.ink, ink.glow, H * 0.008, () => {
        const spine = SPINE_AT * lane;
        ctx.lineWidth = line;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(spine, 0);
        ctx.lineTo(spine, H);
        for (let n = 0, y = TICK_STEP * H * 0.5; y < H; n += 1, y += TICK_STEP * H) {
          ctx.moveTo(spine, y);
          ctx.lineTo(spine - TICKS[n % TICKS.length] * H, y);
        }
        ctx.stroke();
      });

      // Each channel's label, standing up from the hairline and read from below, and its
      // numbers, one under the hairline and one signed near the bottom.
      glowing(ctx, ink.ink, ink.glow, H * 0.008, () => {
        const labelPx = Math.round((LABEL_CAP / 0.72) * H);
        const numberPx = Math.round((NUMBER_CAP / 0.72) * H);
        BANDS.forEach(({ label }, i) => {
          ctx.save();
          ctx.translate((i + LABEL_AT) * lane + (LABEL_CAP / 2) * H, (HAIRLINE - LABEL_LIFT) * H);
          ctx.rotate(-Math.PI / 2);
          ctx.scale(SQUEEZE, 1);
          ctx.font = `700 ${labelPx}px ${CONDENSED}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(label, 0, 0);
          ctx.restore();
          ctx.font = `700 ${numberPx}px ${CONDENSED}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const x = (i + NUMBER_AT) * lane;
          ctx.fillText(two(i + 1), x, (HAIRLINE + NUMBER_DROP) * H);
          ctx.fillText(`-${two(i + 1)}`, x - numberPx * 0.12, LOW_NUMBERS * H);
        });
      });
      sheet.needsUpdate = true;
    }

    fit();
    draw();

    return {
      colour,
      frame: () => {
        if (fit()) draw();
      },
      dispose: () => sheet.dispose(),
    };
  },
};
