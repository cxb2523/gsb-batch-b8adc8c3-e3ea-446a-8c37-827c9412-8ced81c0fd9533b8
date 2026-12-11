// A maker's badge for a camera's stamp: a square of one flat colour with a raspberry cut out
// of it in another, the kind of bright block a body camera's maker puts in the corner of
// its picture. The berry is drawn once on a small canvas, as a cluster of round drupelets
// under a crown of leaves and a stalk; the colours are the filter's to choose.
import { CanvasTexture, LinearFilter, NoColorSpace } from 'three/webgpu';
import { float, max, mix, step, texture, vec4 } from 'three/tsl';

// The canvas is SIZE pixels square. The drupelets sit in rows, this many in each from the
// top, DX apart along a row and DY between rows, each ROUND across; the top row's middle
// is at TOP.
const SIZE = 96;
const ROWS = [4, 5, 4, 3, 2];
const DX = 13;
const DY = 11;
const ROUND = 7.9;
const TOP = 39;
// The crown: pointed leaves fanned about the berry's top, at these angles (degrees, 0
// pointing right and 90 up), each this long and this wide at its middle, and a stalk
// this tall and this thick leaning out from between them.
const LEAVES = [8, 47, 90, 133, 172];
const LEAF = [25, 5.5];
const STALK = [15, 5];

function drawBerry(ctx) {
  const middle = SIZE / 2;
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#fff';
  ROWS.forEach((count, row) => {
    for (let i = 0; i < count; i++) {
      ctx.beginPath();
      ctx.arc(middle + (i - (count - 1) / 2) * DX, TOP + row * DY, ROUND, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // The leaves spring from the top row's middle, each bowed out to either side of its
  // length and drawn to a point; the stalk rises from between them.
  const root = TOP - ROUND * 0.3;
  const [long, wide] = LEAF;
  for (const degrees of LEAVES) {
    const angle = (-degrees * Math.PI) / 180;
    const [ax, ay] = [Math.cos(angle), Math.sin(angle)];
    const tip = [middle + ax * long, root + ay * long];
    const bow = (side) => [middle + ax * long * 0.45 - ay * wide * side, root + ay * long * 0.45 + ax * wide * side];
    ctx.beginPath();
    ctx.moveTo(middle, root);
    ctx.quadraticCurveTo(...bow(1), ...tip);
    ctx.quadraticCurveTo(...bow(-1), middle, root);
    ctx.fill();
  }
  const [tall, thick] = STALK;
  ctx.lineWidth = thick;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(middle, root);
  ctx.quadraticCurveTo(middle + 1, root - tall * 0.6, middle + 5, root - long * 0.55 - tall);
  ctx.stroke();
}

// `rim` is the width of the dark edge round the square, as a share of the badge's side.
// Returns `at(local, fill, cut, edge)`: the badge at `local` (a vec2 node, 0 to 1 across
// the badge from its top left) as colour and coverage, the square in `fill`, the berry in
// `cut` and the rim in `edge` (colour nodes); and `dispose()`.
export function createBadge({ rim = 0.035 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  drawBerry(canvas.getContext('2d'));
  const sheet = new CanvasTexture(canvas);
  sheet.colorSpace = NoColorSpace;
  sheet.flipY = false;
  sheet.generateMipmaps = false;
  sheet.minFilter = LinearFilter;
  sheet.magFilter = LinearFilter;
  const map = texture(sheet);

  const at = (local, fill, cut, edge) => {
    const within = step(0, local.x).mul(step(local.x, 1)).mul(step(0, local.y)).mul(step(local.y, 1));
    // The square sits inside the rim, and the berry fills it.
    const inner = local.sub(rim).div(1 - 2 * rim);
    const room = max(max(inner.x.negate(), inner.x.sub(1)), max(inner.y.negate(), inner.y.sub(1)));
    const square = float(1).sub(step(0, room));
    const berry = map.sample(inner.clamp(0, 1)).a.mul(square);
    return vec4(mix(mix(edge, fill, square), cut, berry), within);
  };

  return { at, dispose: () => sheet.dispose() };
}
