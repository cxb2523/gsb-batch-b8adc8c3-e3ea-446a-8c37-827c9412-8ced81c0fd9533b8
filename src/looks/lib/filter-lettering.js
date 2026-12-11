// Lettering a camera, a recorder or a monitor writes over its own picture, set anywhere on
// the screen: chunky dot-matrix capitals, white with a dark edge, in panels that each sit
// at a point of their own (a corner, the middle, the corner of one tile of a split screen),
// and small marks drawn in the same dots beside the letters. Every canvas pixel is a whole
// number of device pixels, so the dots stay square at any size. The security monitor, the
// body camera and the drone's flight display all letter with it. Make one inside a
// filter's build function: it draws on a canvas.
import { CanvasTexture, NearestFilter, NoColorSpace } from 'three/webgpu';
import { float, floor, max, min, step, texture, vec2, vec4 } from 'three/tsl';
import { CAP_HEIGHT, GLYPH_WIDTH, glyphOf } from './dotmatrix.js';

// On the canvas: a font dot is DOT pixels square, the dark edge EDGE pixels round every dot,
// a character one dot's width on from the last, and a line of text ROW pixels below the last.
const DOT = 3;
const EDGE = 2;
const CAP_PX = CAP_HEIGHT * DOT;
const ROW = CAP_PX + 2 * EDGE + 4;
const ADVANCE = (GLYPH_WIDTH + 1) * DOT;
// The share of the screen's width that a row of panels side by side may take.
const ACROSS_ROOM = 0.9;

// Shapes the dot-matrix font lacks, as rows of dots: a transport's arrows, a stop square, a
// recording dot and the degree sign.
const SHAPES = {
  '°': ['.##..', '#..#.', '#..#.', '.##..', '.....', '.....', '.....'],
  '▶': ['#....', '##...', '###..', '####.', '###..', '##...', '#....'],
  '◀': ['...#.', '..##.', '.###.', '####.', '.###.', '..##.', '...#.'],
  '■': ['.....', '#####', '#####', '#####', '#####', '#####', '.....'],
  '●': ['.....', '.###.', '#####', '#####', '#####', '.###.', '.....'],
};

const bitsOf = (rows) => rows.map((row) => [...row].reduce((bits, dot) => (bits << 1) | (dot === '#' ? 1 : 0), 0));

// `panels` names each block of lettering: `{ columns, rows, at, align, justify }`. `at` is
// where it sits, as shares of the screen from the top left ([x, y], a vec2 node for a
// panel that moves, or a function giving one, called as the lettering is read); `align` is the point of the panel that sits there, as shares of the
// panel ([1, 0] is its top right corner); `justify` sets each line against the panel's
// 'left', 'right' or 'centre'. `marks` are extra characters drawn in dots, each a list of
// up to seven rows (`#` for a dot) of any width, written into a line like any letter, beside
// the shapes above. `cap` is the height of a capital as a share of the screen's height, or
// of the height a 16:9 screen as wide as this one would have, whichever is less, so
// lettering set for a landscape screen still fits across a narrow one (rounded to whole
// pixels a canvas pixel, and never less than one). `across`, if given, is the most columns
// that stand side by side across the screen, in panels beside one another: the lettering
// shrinks, as far as it can, until they fit within ACROSS_ROOM of the screen's width.
export function createLettering({ resolution }, panels, { cap = 0.024, marks = {}, across = 0 } = {}) {
  const extra = Object.fromEntries(Object.entries({ ...SHAPES, ...marks }).map(([character, rows]) => [character, { bits: bitsOf(rows), width: rows[0].length }]));
  const widthOf = (character) => extra[character]?.width ?? GLYPH_WIDTH;
  // Each panel's own block of the canvas, stacked one under another.
  let top = 0;
  const blocks = Object.fromEntries(Object.entries(panels).map(([name, { columns, rows, at = [0, 0], align = [0, 0], justify = 'left' }]) => {
    const block = { w: columns * ADVANCE + 2 * EDGE, h: rows * ROW, top, at, align, justify };
    top += block.h;
    return [name, block];
  }));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(...Object.values(blocks).map((b) => b.w));
  canvas.height = top;
  const ctx = canvas.getContext('2d');
  const sheet = new CanvasTexture(canvas);
  sheet.colorSpace = NoColorSpace;
  sheet.flipY = false;
  sheet.generateMipmaps = false;
  sheet.minFilter = NearestFilter;
  sheet.magFilter = NearestFilter;
  const map = texture(sheet);

  // Draws `text` with its first dot's top left corner at (x, y), in the current fill style,
  // each dot grown by `grow` pixels on every side.
  function dots(text, x, y, grow) {
    let left = x;
    for (const character of text) {
      const { bits, width } = extra[character] ?? { bits: glyphOf(character), width: GLYPH_WIDTH };
      bits.slice(0, CAP_HEIGHT).forEach((row, r) => {
        for (let c = 0; c < width; c++) {
          if (row & (1 << (width - 1 - c))) ctx.fillRect(left + c * DOT - grow, y + r * DOT - grow, DOT + 2 * grow, DOT + 2 * grow);
        }
      });
      left += (width + 1) * DOT;
    }
  }

  const widthOfText = (text) => [...text].reduce((sum, character) => sum + (widthOf(character) + 1) * DOT, 0);
  const piecesOf = (text, fill) => (Array.isArray(text) ? text : [[text, fill]]);

  // A line of text in panel `name`, `row` lines down from its top. `fill` is a CSS colour;
  // the edge is near black unless `edge` says otherwise. `text` may also be a list of
  // `[text, fill]` pieces, set one after another, for a line in more than one colour.
  function write(name, row, text, fill = '#f2f2f2', edge = '#060606') {
    const block = blocks[name];
    const pieces = piecesOf(text, fill);
    const width = pieces.reduce((sum, [piece]) => sum + widthOfText(piece), 0) - DOT;
    const room = block.w - 2 * EDGE;
    const shift = block.justify === 'right' ? room - width : block.justify === 'centre' ? Math.floor((room - width) / 2) : 0;
    const y = block.top + row * ROW + (ROW - CAP_PX) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, block.top, block.w, block.h);
    ctx.clip();
    // Every edge first, so no piece's edge covers a dot of the piece before it.
    for (const [layer, grow] of [['edge', EDGE], ['fill', 0]]) {
      let x = EDGE + Math.max(0, shift);
      for (const [piece, colour = fill] of pieces) {
        ctx.fillStyle = layer === 'edge' ? edge : colour;
        dots(piece, x, y, grow);
        x += widthOfText(piece);
      }
    }
    ctx.restore();
  }

  const clear = () => ctx.clearRect(0, 0, canvas.width, canvas.height);
  const update = () => {
    sheet.needsUpdate = true;
  };

  // Device pixels to a canvas pixel, as the shader works it out, and as the frame's code can.
  const spanned = across * ADVANCE;
  const capped = floor(min(resolution.y, resolution.x.mul(16 / 9)).mul(cap / CAP_PX).add(0.5));
  const scale = max(1, across ? min(capped, floor(resolution.x.mul(ACROSS_ROOM / spanned))) : capped);
  const scaleNow = () => {
    const [w, h] = [resolution.value.x, resolution.value.y];
    const sized = Math.floor(Math.min(h, w * (16 / 9)) * (cap / CAP_PX) + 0.5);
    return Math.max(1, across ? Math.min(sized, Math.floor((w * ACROSS_ROOM) / spanned)) : sized);
  };
  // How many device pixels a line of `text` (a string, or pieces as `write` takes them) spans
  // at the screen's present size, its dark edge included: for choosing a shorter line where
  // a long one would not fit.
  const pixelsOf = (text) => (piecesOf(text).reduce((sum, [piece]) => sum + widthOfText(piece), 0) - DOT + 2 * EDGE) * scaleNow();

  // The lettering at screen point `point` (0 to 1 from the top left), as display colour and
  // coverage (0 or 1). One texture read, however many panels: the panel the point falls in
  // is worked out first. Panels should not overlap; where they do, the later one wins.
  const at = (point) => {
    const px = point.mul(resolution);
    let texel = vec2(-1);
    let inside = float(0);
    for (const block of Object.values(blocks)) {
      const size = vec2(block.w, block.h).mul(scale);
      const where = typeof block.at === 'function' ? block.at() : block.at;
      const anchor = (where.isNode ? where : vec2(...where)).mul(resolution);
      const origin = floor(anchor.sub(size.mul(vec2(...block.align))));
      const local = floor(px.sub(origin).div(scale));
      const within = step(0, local.x).mul(step(local.x, block.w - 1)).mul(step(0, local.y)).mul(step(local.y, block.h - 1));
      texel = within.greaterThan(0.5).select(local.add(vec2(0, block.top)), texel);
      inside = max(inside, within);
    }
    const ink = map.sample(texel.add(0.5).div(vec2(canvas.width, canvas.height)));
    return vec4(ink.rgb, ink.a.mul(inside));
  };

  clear();
  update();
  // `scale` is how many device pixels a canvas pixel takes (a node) and `line` how many
  // canvas pixels a line of text is tall, for whatever is set beside the lettering.
  return { write, clear, update, at, pixelsOf, scale, line: ROW, dispose: () => sheet.dispose() };
}
