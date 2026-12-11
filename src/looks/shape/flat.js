// The ridge as it has always been: rows straight across, stepping back along z.
import { vec3 } from 'three/tsl';

export default {
  name: 'flat',
  // Its rows grow wider with a span past 1.
  widens: true,
  place: ({ along, height, row, WIDTH, wide }) => vec3(along.sub(0.5).mul(WIDTH).mul(wide), height, row.z),
  // One flat patch, as `place` lays the rows out, for things that stand on the ridge.
  faces: ({ WIDTH }) => [{ origin: [-WIDTH / 2, 0, 0], along: [WIDTH, 0, 0], back: [0, 0, -1], up: [0, 1, 0] }],
};
