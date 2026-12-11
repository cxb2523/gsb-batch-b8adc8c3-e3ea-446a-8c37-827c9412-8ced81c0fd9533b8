// The lettering on a blueprint: the title block in the sheet's corner and the figures that
// stand beside its dimension lines, in a drawing office's plain upright capitals, drawn
// white on a clear canvas. Make one inside a filter's build function: it draws on a canvas.
import { CanvasTexture, LinearFilter, NoColorSpace } from 'three/webgpu';
import { step, texture, vec2 } from 'three/tsl';

// The title block's size, and each figure's slot, in CSS pixels. The canvas holds the title
// block above a column of slots, at SCALE canvas pixels to a CSS pixel.
export const TITLE = [312, 90];
export const SLOT = [170, 20];
const SCALE = 2;
// Lettering: a plain sans serif, as near the single-stroke capitals of a drawing office as
// the system's fonts come.
const FACE = '"Helvetica Neue", Helvetica, Arial, sans-serif';

// `slots` is how many figures can be shown at once. Returns `{ title(fields), figure(i,
// text), update, at(local, slot), dispose }`: `at` reads the lettering at `local`, CSS
// pixels from the top left of the title block (slot -1) or of figure slot `slot`, and
// `figure` gives back the width of what it wrote, in CSS pixels.
export function createSheet(slots) {
  const canvas = document.createElement('canvas');
  canvas.width = TITLE[0] * SCALE;
  canvas.height = (TITLE[1] + slots * SLOT[1]) * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  const sheet = new CanvasTexture(canvas);
  sheet.colorSpace = NoColorSpace;
  sheet.flipY = false;
  sheet.generateMipmaps = false;
  sheet.minFilter = LinearFilter;
  sheet.magFilter = LinearFilter;
  const map = texture(sheet);

  const lettering = (size, weight = 500) => {
    ctx.font = `${weight} ${size}px ${FACE}`;
    ctx.letterSpacing = `${(size * 0.08).toFixed(1)}px`;
  };

  // The title block: a ruled box of cells, each with a small caption over its entry.
  // `fields` is `{ title, scale, sheet, date, drawn, checked, number }`.
  function title(fields) {
    const [w, h] = TITLE;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.lineWidth = 0.9;
    const rows = [1, 40, 65, h - 1];
    for (const y of rows.slice(1, -1)) {
      ctx.beginPath();
      ctx.moveTo(1, y);
      ctx.lineTo(w - 1, y);
      ctx.stroke();
    }
    const cells = [
      [rows[1], rows[2], [[0, 100, 'SCALE', fields.scale], [100, 196, 'SHEET', fields.sheet], [196, w, 'DATE', fields.date]]],
      [rows[2], rows[3], [[0, 100, 'DRAWN', fields.drawn], [100, 196, 'CHECKED', fields.checked], [196, w, 'DWG NO.', fields.number]]],
    ];
    for (const [top, bottom, row] of cells) {
      for (const [left, right, caption, entry] of row) {
        if (left > 0) {
          ctx.beginPath();
          ctx.moveTo(left, top);
          ctx.lineTo(left, bottom);
          ctx.stroke();
        }
        lettering(6.5);
        ctx.fillText(caption, left + 5, top + 9);
        lettering(10.5);
        ctx.fillText(entry, left + 5, bottom - 5);
      }
    }
    lettering(6.5);
    ctx.fillText('TITLE', 6, 11);
    lettering(17, 600);
    ctx.fillText(fields.title, 6, 33);
  }

  // A figure, centred in slot `i`.
  function figure(i, text) {
    const top = TITLE[1] + i * SLOT[1];
    ctx.clearRect(0, top, SLOT[0], SLOT[1]);
    ctx.fillStyle = '#ffffff';
    lettering(11);
    ctx.textAlign = 'center';
    ctx.fillText(text, SLOT[0] / 2, top + SLOT[1] - 5);
    ctx.textAlign = 'left';
    return Math.min(ctx.measureText(text).width, SLOT[0]);
  }

  const size = vec2(canvas.width, canvas.height);
  // The lettering's coverage (0 to 1) at `local` CSS pixels into the title block (`slot`
  // -1) or a figure's slot, 0 outside it.
  const at = (local, slot = -1) => {
    const [w, h] = slot < 0 ? TITLE : SLOT;
    const top = slot < 0 ? 0 : TITLE[1] + slot * SLOT[1];
    const inside = step(0, local.x).mul(step(local.x, w)).mul(step(0, local.y)).mul(step(local.y, h));
    return map.sample(local.add(vec2(0, top)).mul(SCALE).div(size)).a.mul(inside);
  };

  return {
    title,
    figure,
    update: () => {
      sheet.needsUpdate = true;
    },
    at,
    dispose: () => sheet.dispose(),
  };
}
