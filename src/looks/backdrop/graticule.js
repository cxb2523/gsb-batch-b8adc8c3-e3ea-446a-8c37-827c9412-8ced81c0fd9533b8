// The frame of a tracking instrument's graph, as a command centre's screen shows it in an
// old anime: two glowing rails above and below the plot, a lattice of small crosses inside,
// a close ruler down the left and a sparse one down the right, a signed axis under the plot
// counting from the middle, a timecode running in thin vector figures in the top right,
// and a boxed label in compressed capitals beside a pair of heavy kanji in the top left.
// Everything is set out by shares of the picture's height, so it fits any screen. Made for
// the bundle shape, whose strands it frames.
import { CanvasTexture, LinearFilter, SRGBColorSpace, Vector4 } from 'three/webgpu';
import { mix, step, texture, uniform } from 'three/tsl';

// The canvas is drawn with at most this many of its pixels to a CSS pixel, and the
// timecode is redrawn this many times a second, as film frames come.
const FINEST = 2;
const FRAMES = 24;

// The plot, as shares of the picture's height from its top: where the two rails run, and
// how thick they are.
const RAIL_TOP = 0.113;
const RAIL_BOTTOM = 0.878;
const RAIL = 0.0105;
// The crosses: a square lattice PITCH apart, one of its columns CROSS_X right of the
// middle and one of its rows at CROSS_Y; each cross's arms reach ARM from its middle.
const PITCH = 0.309;
const CROSS_X = 0.167;
const CROSS_Y = 0.479;
const ARM = 0.017;
// The width of the thin lines everything is drawn in.
const STROKE = 0.0023;
// The rulers: the close one on the left, INSET from the picture's edge, a tick every
// CLOSE; the sparse one on the right, a tick every SPARSE and fainter; each tick TICK long.
const INSET = 0.118;
const CLOSE = 0.0076;
const SPARSE = 0.0307;
const TICK = 0.0205;
const FAINT = 0.55;
// The axis under the plot: its dotted line at AXIS_Y, a dot every DOT, a figure every
// UNIT across from the middle, ticks at each and half way between, and the figures below.
const AXIS_Y = 0.912;
const DOT = 0.0104;
const UNIT = 0.1235;
const FIGURES_Y = 0.966;
const FIGURE_CAP = 0.026;
// The timecode: its figures' height and width, the room between them, and its middle's
// height from the top; it ends EDGE from the picture's right edge.
const CODE_HIGH = 0.047;
const CODE_WIDE = 0.022;
const CODE_GAP = 0.012;
const CODE_Y = 0.058;
const EDGE = 0.03;
// The label: its box's top, height and corner, the room inside it, its capitals' height
// and how far they are squeezed across, and the kanji's tracking (a share of their size).
const LABEL_TOP = 0.022;
const LABEL_HIGH = 0.064;
const LABEL_CORNER = 0.009;
const LABEL_PAD = 0.016;
const LABEL_CAP = 0.036;
const SQUEEZE = 0.72;
const KANJI_TRACK = 0.35;
const LABEL = 'WAVEFORM SYNCHRONIZATION';
const KANJI = '波形同期';

// The faces, best first: compressed capitals, plain bold figures and a heavy Mincho.
const CONDENSED = '"DIN Condensed", "Helvetica Neue", "Arial Narrow", Bahnschrift, sans-serif';
const FIGURES = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif CJK JP", "Noto Serif JP", serif';

// Lit ink on a dark ground, and on a light one: the graph's pale peach in a red glow, and
// the label's signal orange in its own.
const INKS = {
  dark: { line: '#ffe7dc', glow: 'rgba(255, 62, 24, 0.9)', label: '#f47b14', labelGlow: 'rgba(244, 96, 20, 0.85)' },
  light: { line: '#3a0d06', glow: 'rgba(220, 40, 10, 0.22)', label: '#b84a00', labelGlow: 'rgba(200, 70, 0, 0.2)' },
};

// The seven strokes of a figure, each from one corner of its box to another (0 to 1
// across, 0 to 1 down), and which strokes each figure lights.
const STROKES = {
  a: [[0, 0], [1, 0]], b: [[1, 0], [1, 0.5]], c: [[1, 0.5], [1, 1]], d: [[0, 1], [1, 1]],
  e: [[0, 0.5], [0, 1]], f: [[0, 0], [0, 0.5]], g: [[0, 0.5], [1, 0.5]],
};
const LIT = {
  0: 'abcdef', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'gfabcd',
};

const two = (n) => String(n).padStart(2, '0');
// Seconds as the timecode shows them: minutes, seconds, thousandths, then the film frame
// within the second.
const codeOf = (seconds) => {
  const s = Math.floor(seconds);
  const thousandths = Math.floor((seconds - s) * 1000);
  return `±${Math.floor(s / 60) % 10}:${two(s % 60)}:${String(thousandths).padStart(3, '0')} ${two(Math.floor((seconds - s) * FRAMES))}`;
};

export default {
  name: 'graticule',
  build: ({ uv, background, light, resolution, pixelRatio }) => {
    const ink = light.value > 0.5 ? INKS.light : INKS.dark;
    // The palette's background as the canvas wants it; the frame is drawn again if it changes.
    const groundNow = () => `#${background.value.getHexString()}`;
    let ground = groundNow();

    const sheetOf = (canvas) => {
      const made = new CanvasTexture(canvas);
      made.colorSpace = SRGBColorSpace;
      made.generateMipmaps = false;
      made.minFilter = LinearFilter;
      made.magFilter = LinearFilter;
      return made;
    };
    const frame = document.createElement('canvas');
    const code = document.createElement('canvas');
    let sheet = sheetOf(frame);
    let codeSheet = sheetOf(code);
    const frameMap = texture(sheet, uv);
    // Where the timecode's canvas sits on the screen: its left and bottom edges, then its
    // width and height, as shares of the screen (from the bottom left, as `uv` runs).
    const codeBox = uniform(new Vector4());
    const local = uv.sub(codeBox.xy).div(codeBox.zw);
    const codeMap = texture(codeSheet, local);

    // Drawn at the canvas's size: `H` is its height in pixels and `W` its width.
    let W = 0;
    let H = 0;
    function fit() {
      const ratio = pixelRatio.value || 1;
      const scale = Math.min(ratio, FINEST);
      const across = Math.max(2, Math.round((resolution.value.x / ratio) * scale));
      const down = Math.max(2, Math.round((resolution.value.y / ratio) * scale));
      if (frame.width === across && frame.height === down) return false;
      // A texture keeps the size it was first drawn at, so a new size needs a new one.
      sheet.dispose();
      codeSheet.dispose();
      frame.width = across;
      frame.height = down;
      W = across;
      H = down;
      code.width = Math.ceil(H * 0.62);
      code.height = Math.ceil(H * 0.1);
      sheet = sheetOf(frame);
      codeSheet = sheetOf(code);
      frameMap.value = sheet;
      codeMap.value = codeSheet;
      return true;
    }

    // Draws with a glow under it: `paint(ctx)` is called twice, once with the glow's
    // shadow and once crisp on top.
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

    function drawFrame() {
      const ctx = frame.getContext('2d');
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, W, H);
      const line = Math.max(1, H * STROKE);
      const middle = W / 2;
      const blur = H * 0.007;
      ctx.lineCap = 'butt';

      glowing(ctx, ink.line, ink.glow, H * 0.012, () => {
        for (const y of [RAIL_TOP, RAIL_BOTTOM]) ctx.fillRect(0, (y - RAIL / 2) * H, W, RAIL * H);
      });

      glowing(ctx, ink.line, ink.glow, blur, () => {
        ctx.lineWidth = line;
        ctx.beginPath();
        // The crosses, inside the plot and clear of the rulers.
        const leftmost = (INSET + TICK + 0.05) * H;
        for (let n = -12; n <= 12; n++) {
          const x = middle + (CROSS_X + n * PITCH) * H;
          if (x < leftmost || x > W - leftmost) continue;
          for (let m = -3; m <= 3; m++) {
            const y = (CROSS_Y + m * PITCH) * H;
            if (y < (RAIL_TOP + 0.04) * H || y > (RAIL_BOTTOM - 0.04) * H) continue;
            ctx.moveTo(x - ARM * H, y);
            ctx.lineTo(x + ARM * H, y);
            ctx.moveTo(x, y - ARM * H);
            ctx.lineTo(x, y + ARM * H);
          }
        }
        // The close ruler down the left.
        const left = INSET * H;
        for (let y = (RAIL_TOP + 0.014) * H; y < (RAIL_BOTTOM - 0.012) * H; y += CLOSE * H) {
          ctx.moveTo(left, y);
          ctx.lineTo(left + TICK * H, y);
        }
        // The axis's ticks: tall at each figure, short half way, tallest at the middle.
        const units = Math.floor((W / 2 - 0.035 * H) / (UNIT * H));
        for (let n = -units * 2; n <= units * 2; n++) {
          const x = middle + (n / 2) * UNIT * H;
          const [from, to] = n === 0 ? [0.886, 0.93] : n % 2 === 0 ? [0.895, 0.926] : [0.904, 0.92];
          ctx.moveTo(x, from * H);
          ctx.lineTo(x, to * H);
        }
        ctx.stroke();
        // The axis's dotted line.
        const dot = Math.max(1, line);
        for (let x = middle % (DOT * H); x < W; x += DOT * H) ctx.fillRect(x - dot / 2, AXIS_Y * H - dot / 2, dot, dot);
        // The figures under it, signed.
        ctx.font = `700 ${Math.round((FIGURE_CAP / 0.72) * H)}px ${FIGURES}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        for (let n = -units; n <= units; n++) {
          const label = n === 0 ? '0' : n > 0 ? `+${n}` : `-${-n}`;
          ctx.fillText(label, middle + n * UNIT * H, (FIGURES_Y + FIGURE_CAP / 2) * H);
        }
      });

      // The sparse ruler down the right, fainter.
      ctx.save();
      ctx.globalAlpha = FAINT;
      glowing(ctx, ink.line, ink.glow, blur, () => {
        ctx.lineWidth = line;
        ctx.beginPath();
        const right = W - INSET * H;
        for (let y = (RAIL_TOP + 0.03) * H; y < (RAIL_BOTTOM - 0.02) * H; y += SPARSE * H) {
          ctx.moveTo(right - TICK * H, y);
          ctx.lineTo(right, y);
        }
        ctx.stroke();
      });
      ctx.restore();

      // The label: compressed capitals in a round-cornered box, then the kanji, tracked out.
      glowing(ctx, ink.label, ink.labelGlow, H * 0.008, () => {
        const capPx = LABEL_CAP * H;
        ctx.font = `700 ${Math.round(capPx / 0.72)}px ${CONDENSED}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const textWide = ctx.measureText(LABEL).width * SQUEEZE;
        const x = 0.035 * H;
        const top = LABEL_TOP * H;
        const high = LABEL_HIGH * H;
        const wide = textWide + 2 * LABEL_PAD * H;
        ctx.lineWidth = Math.max(1, H * 0.0028);
        ctx.beginPath();
        ctx.roundRect(x, top, wide, high, LABEL_CORNER * H);
        ctx.stroke();
        ctx.save();
        ctx.translate(x + LABEL_PAD * H, top + high / 2 + capPx / 2);
        ctx.scale(SQUEEZE, 1);
        ctx.fillText(LABEL, 0, 0);
        ctx.restore();
        const kanjiPx = high * 0.82;
        ctx.font = `800 ${Math.round(kanjiPx)}px ${MINCHO}`;
        ctx.textBaseline = 'middle';
        let at = x + wide + 0.03 * H;
        for (const character of KANJI) {
          ctx.fillText(character, at, top + high / 2 + kanjiPx * 0.04);
          at += kanjiPx * (1 + KANJI_TRACK);
        }
      });
      sheet.needsUpdate = true;
    }

    // The timecode in thin vector figures, right-aligned in its own canvas.
    function drawCode(text) {
      const ctx = code.getContext('2d');
      ctx.clearRect(0, 0, code.width, code.height);
      const high = CODE_HIGH * H;
      const wide = CODE_WIDE * H;
      const gap = CODE_GAP * H;
      const narrow = gap * 0.9;
      const advance = (character) => (character === ':' ? narrow : character === ' ' ? gap * 1.2 : wide) + gap;
      const total = [...text].reduce((sum, character) => sum + advance(character), 0) - gap;
      const x = code.width - total - 0.006 * H;
      const top = (code.height - high) / 2;
      glowing(ctx, ink.line, ink.glow, H * 0.008, () => {
        let at = x;
        ctx.lineWidth = Math.max(1, H * 0.0034);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (const character of text) {
          if (character === ':') {
            for (const y of [0.32, 0.72]) ctx.rect(at + narrow / 2 - ctx.lineWidth / 2, top + high * y - ctx.lineWidth / 2, ctx.lineWidth, ctx.lineWidth);
          } else if (character === '±') {
            const s = wide * 0.6;
            const cx = at + wide / 2;
            const cy = top + high * 0.42;
            ctx.moveTo(cx - s / 2, cy);
            ctx.lineTo(cx + s / 2, cy);
            ctx.moveTo(cx, cy - s / 2);
            ctx.lineTo(cx, cy + s / 2);
            ctx.moveTo(cx - s / 2, cy + s * 0.95);
            ctx.lineTo(cx + s / 2, cy + s * 0.95);
          } else if (character === '1') {
            ctx.moveTo(at + wide / 2, top);
            ctx.lineTo(at + wide / 2, top + high);
          } else if (LIT[character]) {
            for (const name of LIT[character]) {
              const [[x0, y0], [x1, y1]] = STROKES[name];
              ctx.moveTo(at + x0 * wide, top + y0 * high);
              ctx.lineTo(at + x1 * wide, top + y1 * high);
            }
          }
          at += advance(character);
        }
        ctx.stroke();
      });
      codeSheet.needsUpdate = true;
    }

    // Puts the timecode's canvas with its right edge EDGE from the screen's and its middle
    // CODE_Y from the top.
    function placeCode() {
      const w = code.width / W;
      const h = code.height / H;
      codeBox.value.set(1 - EDGE * (H / W) - w, 1 - CODE_Y - h / 2, w, h);
    }

    fit();
    drawFrame();
    placeCode();
    let shown = '';
    let since = Infinity;
    let started = null;

    // The timecode over the frame, where its canvas lies.
    const inside = step(0, local.x).mul(step(local.x, 1)).mul(step(0, local.y)).mul(step(local.y, 1));
    const colour = mix(frameMap.rgb, codeMap.rgb, codeMap.a.mul(inside));

    return {
      colour,
      frame: ({ seconds, dt }) => {
        const resized = fit();
        if (resized || groundNow() !== ground) {
          ground = groundNow();
          drawFrame();
          placeCode();
          shown = '';
        }
        if (started === null) started = seconds;
        since += dt;
        if (since < 1 / FRAMES) return;
        since = 0;
        const text = codeOf(Math.max(0, seconds - started));
        if (text === shown) return;
        shown = text;
        drawCode(text);
      },
      dispose: () => {
        sheet.dispose();
        codeSheet.dispose();
      },
    };
  },
};
