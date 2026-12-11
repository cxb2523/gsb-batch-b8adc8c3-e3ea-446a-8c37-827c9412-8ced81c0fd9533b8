import { readDefined } from '../core/prelude';
/**
 * 2D Canvas stencil drawing, font metrics, and weathering helpers (used by decals.ts).
 */

interface DrawTextOpts {
  font?: string;
  weight?: string | number;
  spacing?: number;
  bridges?: boolean;
  maxW?: number;
  fitW?: number;
  align?: string;
}
type Rgb = readonly number[];
type RandFn = () => number;

const STENCIL_FONT_DISPLAY =
    '"Big Shoulders Display", "Barlow Condensed", "Arial Narrow", Impact, "Helvetica Neue", Arial, sans-serif',
  STENCIL_FONT_SANS = '"Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif',
  STENCIL_FONT_MONO = '"IBM Plex Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace',
  STENCIL_PALETTE = {
    white: [226, 223, 213],
    black: [24, 24, 26],
    yellow: [222, 172, 30],
    red: [168, 36, 28],
    navy: [24, 38, 58],
    orange: [206, 100, 30],
  },
  stencilRgba = (rgb: Rgb, alpha: number = 1): string =>
    `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`,
  noBridgeChars = new Set(['I', '1', ' ', '-', '.', '/', ':', ',', "'", '!', '\xB7']);

const mulberry32 = function mulberry32(seed: number) {
  let state = seed >>> 0;
  return (): number => {
    state = state | 0;
    state = (state + 1_831_565_813) | 0;
    let hash = Math.imul(state ^ (state >>> 15), 1 | state);
    return (
      (hash = (hash + Math.imul(hash ^ (hash >>> 7), 61 | hash)) ^ hash),
      ((hash ^ (hash >>> 14)) >>> 0) / 4_294_967_296
    );
  };
};

const hashString = function hashString(str: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < str.length; i += 1) {
    hash = hash ^ str.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
};

const makeCanvas = function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  return ((canvas.width = width), (canvas.height = height), canvas);
};

const traceBlobPath = function traceBlobPath(
  ctx2d: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rand: RandFn,
  jitter: number = 0.35,
  segments: number = 9,
): void {
  ctx2d.beginPath();
  for (let i = 0; i < segments; i += 1) {
    const ang = (i / segments) * Math.PI * 2,
      pointRadius = radius * (1 - jitter + rand() * jitter * 2),
      px = cx + Math.cos(ang) * pointRadius,
      py = cy + Math.sin(ang) * pointRadius;
    if (i) {
      ctx2d.lineTo(px, py);
    } else {
      ctx2d.moveTo(px, py);
    }
  }
  ctx2d.closePath();
};

const distressCanvas = function distressCanvas(
  ctx2d: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number,
  rand: RandFn,
): void {
  if (amount <= 0) {
    return;
  }
  ctx2d.save();
  ctx2d.globalCompositeOperation = 'destination-out';
  const blobs = Math.floor((amount * width * height) / 700);
  for (let i = 0; i < blobs; i += 1) {
    const blobRadius = rand() ** 3 * height * 0.09 + 0.6;
    ctx2d.globalAlpha = 0.45 + rand() * 0.55;
    traceBlobPath(ctx2d, rand() * width, rand() * height, blobRadius, rand, 0.5, 7);
    ctx2d.fill();
  }
  ctx2d.lineCap = 'round';
  for (let i = 0; i < amount * 16; i += 1) {
    const px = rand() * width,
      py = rand() * height,
      ang = (rand() - 0.5) * 0.7,
      len = (0.1 + rand() * 0.5) * width;
    ctx2d.globalAlpha = 0.5 + rand() * 0.5;
    ctx2d.lineWidth = 0.5 + rand() * rand() * 3;
    ctx2d.beginPath();
    ctx2d.moveTo(px, py);
    ctx2d.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
    ctx2d.stroke();
  }
  ctx2d.globalAlpha = 0.8;
  for (let i = 0; i < (amount * width * height) / 60; i += 1) {
    ctx2d.fillRect(rand() * width, rand() * height, 1 + rand(), 1 + rand());
  }
  for (let i = 0; i < amount * 6; i += 1) {
    const px = rand() * width,
      py = rand() * height,
      rad = (0.1 + rand() * 0.25) * height,
      grad = ctx2d.createRadialGradient(px, py, 0, px, py, rad);
    grad.addColorStop(0, `rgba(0,0,0,${0.25 + rand() * 0.4})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx2d.globalAlpha = 1;
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  ctx2d.restore();
};

const measureStencilText = function measureStencilText(
  ctx2d: CanvasRenderingContext2D,
  chars: string,
  sizePx: number,
  font: string,
  weight: string | number,
  spacing: number,
): number {
  ctx2d.font = `${weight} ${sizePx}px ${font}`;
  let total = 0;
  for (const ch of chars) {
    total += ctx2d.measureText(ch).width + spacing;
  }
  return total - spacing;
};

const drawStencilText = function drawStencilText(
  ctx2d: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  sizePx: number,
  color: string,
  opts: DrawTextOpts = {},
): number {
  const font =
      opts.font === 'sans'
        ? STENCIL_FONT_SANS
        : opts.font === 'mono'
          ? STENCIL_FONT_MONO
          : STENCIL_FONT_DISPLAY,
    weight = opts.weight || 700,
    spacing = opts.spacing !== undefined ? opts.spacing : sizePx * 0.06,
    bridges = opts.font !== 'sans' && opts.font !== 'mono' && opts.bridges !== false,
    textW = measureStencilText(ctx2d, text, sizePx, font, weight, spacing),
    scale = opts.maxW && textW > opts.maxW ? opts.maxW / textW : opts.fitW ? opts.fitW / textW : 1,
    canvas = makeCanvas(Math.ceil(textW * scale) + 8, Math.ceil(sizePx * 1.4)),
    cg = canvas.getContext('2d');
  readDefined(cg).font = `${weight} ${sizePx}px ${font}`;
  readDefined(cg).textBaseline = 'alphabetic';
  readDefined(cg).fillStyle = color;
  readDefined(cg).scale(scale, 1);
  let cursor = 4 / scale;
  const baseline = sizePx * 1.08;
  for (const ch of text) {
    const cw = readDefined(cg).measureText(ch).width;
    readDefined(cg).fillText(ch, cursor, baseline);
    if (bridges && !noBridgeChars.has(ch)) {
      readDefined(cg).save();
      readDefined(cg).globalCompositeOperation = 'destination-out';
      readDefined(cg).fillRect(cursor + cw * 0.5 - sizePx * 0.032, 0, sizePx * 0.064, sizePx * 1.4);
      readDefined(cg).restore();
    }
    cursor += cw + spacing;
  }
  const drawX =
    opts.align === 'center'
      ? x - (textW * scale) / 2
      : opts.align === 'right'
        ? x - textW * scale
        : x;
  return (ctx2d.drawImage(canvas, drawX - 4, y - baseline), textW * scale);
};

export {
  mulberry32,
  hashString,
  makeCanvas,
  traceBlobPath,
  distressCanvas,
  measureStencilText,
  drawStencilText,
  stencilRgba,
  STENCIL_FONT_DISPLAY,
  STENCIL_FONT_SANS,
  STENCIL_PALETTE,
};
