import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import { uvTransformRows } from './scene-shapes';

describe('texture uv transform matches three r180 Texture.updateMatrix', () => {
  it('offset / repeat / rotation / center', () => {
    for (const [ox, oy, rx, ry, rot, cx, cy] of [
      [0, 0, 1, 1, 0, 0, 0],
      [0.25, -0.5, 1 / 6, 1 / 2.4, 0, 0, 0],
      [0.1, 0.2, 2, 3, 0.7, 0.5, 0.5],
    ] as const) {
      const ref = new T.Texture();
      ref.offset.set(ox, oy);
      ref.repeat.set(rx, ry);
      ref.rotation = rot;
      ref.center.set(cx, cy);
      ref.updateMatrix();
      const e = ref.matrix.elements as number[];
      const got = uvTransformRows({
        offset: { x: ox, y: oy },
        repeat: { x: rx, y: ry },
        rotation: rot,
        center: { x: cx, y: cy },
      });
      const want = [e[0], e[3], e[6], e[1], e[4], e[7]];
      got.forEach((v, i) => expect(v).toBeCloseTo(want[i] as number, 10));
    }
  });

  it('no texture is the identity', () => {
    expect(uvTransformRows(null)).toEqual([1, 0, 0, 0, 1, 0]);
  });
});
