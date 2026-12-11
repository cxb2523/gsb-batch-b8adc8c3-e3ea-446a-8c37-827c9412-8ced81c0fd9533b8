// The fixed legends of a fluorescent display panel (words, scale marks, indicator lamps and
// meter segments), painted on a canvas at one pixel for each dot of the panel's lettering.
// A pixel's red is how brightly that dot glows when it is simply on, its green the phosphor
// it glows in (0 the main colour, 0.5 amber, 1 red), and its blue which switched part it
// belongs to: 0 for none, 1 to 63 the segments of the first meter, 65 to 127 those of the
// second, 200 and up the indicators. Alpha marks every dot there is, lit or not, since an
// unlit segment still shows faintly through the glass. Make one inside a filter's build
// function: it draws on a canvas.
import { CanvasTexture, NearestFilter, NoColorSpace, Vector2 } from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { CAP_HEIGHT, GLYPH_WIDTH, glyphOf } from './dotmatrix.js';

// Shapes the dot-matrix font lacks, as rows of dots: the transport's play and stop.
const EXTRA = {
  '▶': ['#....', '##...', '###..', '####.', '###..', '##...', '#....'],
  '■': ['.....', '#####', '#####', '#####', '#####', '#####', '.....'],
};
const bitsOf = (rows) => rows.map((row) => [...row].reduce((bits, dot) => (bits << 1) | (dot === '#' ? 1 : 0), 0));
const EXTRA_BITS = Object.fromEntries(Object.entries(EXTRA).map(([character, rows]) => [character, bitsOf(rows)]));

// A character takes its five dots and one of space.
export const ADVANCE = GLYPH_WIDTH + 1;
export const widthOf = (text) => [...text].length * ADVANCE - 1;
export const CAP = CAP_HEIGHT;
// The blue of a meter's segments and of the indicators.
export const METER_IDS = [0, 64];
export const INDICATOR_ID = 200;

export function createLegends() {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const sheet = new CanvasTexture(canvas);
  // The values are data, not colours, and every dot is read whole.
  sheet.colorSpace = NoColorSpace;
  sheet.flipY = false;
  sheet.generateMipmaps = false;
  sheet.minFilter = NearestFilter;
  sheet.magFilter = NearestFilter;
  const map = texture(sheet);
  // The sheet's size in dots.
  const size = uniform(new Vector2(1, 1));

  // A texture keeps its first size on the graphics card, so it is let go before the
  // canvas changes size and made again at the next upload.
  function resize(width, height) {
    if (canvas.width === width && canvas.height === height) return;
    sheet.dispose();
    canvas.width = width;
    canvas.height = height;
    size.value.set(width, height);
  }

  const style = ({ lit = 1, hue = 0, id = 0 } = {}) => `rgb(${Math.round(lit * 255)}, ${Math.round(hue * 255)}, ${id})`;

  // `text` with its first dot's top left at (x, y), or its last dot's top right with
  // `align: 'right'`, or centred on x with `align: 'centre'`.
  function write(text, x, y, { align = 'left', ...look } = {}) {
    const width = widthOf(text);
    let left = align === 'right' ? x - width + 1 : align === 'centre' ? x - Math.floor(width / 2) : x;
    ctx.fillStyle = style(look);
    for (const character of text) {
      const rows = EXTRA_BITS[character] ?? glyphOf(character);
      rows.slice(0, CAP_HEIGHT).forEach((bits, r) => {
        for (let c = 0; c < GLYPH_WIDTH; c++) {
          if (bits & (1 << (GLYPH_WIDTH - 1 - c))) ctx.fillRect(left + c, y + r, 1, 1);
        }
      });
      left += ADVANCE;
    }
  }

  // A solid block of dots, w by h, from (x, y).
  function block(x, y, w, h, look) {
    ctx.fillStyle = style(look);
    ctx.fillRect(x, y, w, h);
  }

  const clear = () => ctx.clearRect(0, 0, canvas.width, canvas.height);
  const update = () => {
    sheet.needsUpdate = true;
  };

  return { map, size, resize, write, block, clear, update, dispose: () => sheet.dispose() };
}
