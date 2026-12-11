// Where the output's picture sits in the desk's preview, and where a point on the preview
// falls on the picture. The picture keeps its own shape and is centred, with bars of the
// preview's ground beside it or above and below it (letterboxed).

// The picture inside a preview of `box` size ({ width, height } in CSS pixels), for an
// output of `output` size: { left, top, width, height }, in the box's pixels.
export function pictureBox(box, output) {
  const scale = Math.min(box.width / output.width, box.height / output.height);
  const width = output.width * scale;
  const height = output.height * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

const known = (box, output) => box?.width > 0 && box?.height > 0 && output?.width > 0 && output?.height > 0;

// A point in the box as shares of the picture, from 0 at its left and top to 1 at its right
// and bottom, past those for a point outside it. Null when there is no picture to be on.
export function shareOf(point, box, output) {
  if (!known(box, output)) return null;
  const picture = pictureBox(box, output);
  return { x: (point.x - picture.left) / picture.width, y: (point.y - picture.top) / picture.height };
}

// As `shareOf`, but null for a point in the bars: only a point on the picture is anywhere.
export function shareOnPicture(point, box, output) {
  const share = shareOf(point, box, output);
  if (!share || share.x < 0 || share.x > 1 || share.y < 0 || share.y > 1) return null;
  return share;
}
