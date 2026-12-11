import { describe, expect, it } from 'vitest';
import { nearestRainBoxes } from './rain';

const box = (x: number, z: number) => ({
  min: { x: x - 1, y: 0, z: z - 1 },
  max: { x: x + 1, y: 3, z: z + 1 },
});

describe('nearestRainBoxes', () => {
  it('keeps every box when there are four or fewer', () => {
    expect([...nearestRainBoxes([box(0, 0), box(10, 0)], 0, 0)]).toEqual([0, 1, -1, -1]);
  });

  it('picks the four boxes nearest the camera, the one it stands in first', () => {
    const boxes = [box(-40, 0), box(30, 0), box(-20, 0), box(0, 0), box(10, 0), box(50, 0)];
    expect([...nearestRainBoxes(boxes, 0.5, 0)]).toEqual([3, 4, 2, 1]);
  });
});
