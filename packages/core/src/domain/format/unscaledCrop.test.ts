import { describe, expect, it } from 'vitest';

import type { RecordingInfo, WindowCrop } from './info/RecordingInfo';
import { unscaledCropOf } from './unscaledCrop';

/**
 * A window record cropping `sensor`-pixel squares to `crop`, placing no offset.
 */
function windowCropOf(sensor: number, crop: number): WindowCrop {
  return {
    sensorWidth: sensor,
    sensorHeight: sensor,
    cropWidth: crop,
    cropHeight: crop,
    cropOffsetX: undefined,
    cropOffsetY: undefined,
  };
}

function infoOf(
  windowCrop: WindowCrop | undefined,
  frame: number,
): Pick<RecordingInfo, 'windowCrop' | 'dimension'> {
  return { windowCrop, dimension: { width: frame, height: frame } };
}

const ONE_X2_WINDOW = windowCropOf(3040, 2880);
const X5_WINDOW = windowCropOf(5376, 5312);
const X6_WINDOW = windowCropOf(7744, 7680);

/**
 * The crop of the ONE X2's 2880-pixel frames, its window record changed as given.
 */
function oneX2CropWith(change: Partial<WindowCrop>): ReturnType<typeof unscaledCropOf> {
  return unscaledCropOf(infoOf({ ...ONE_X2_WINDOW, ...change }, 2880));
}

describe('unscaledCropOf', () => {
  it("reads the ONE X2's frames, the size of its crop, as that crop of its squares, unscaled", () => {
    expect(unscaledCropOf(infoOf(ONE_X2_WINDOW, 2880))).toEqual({
      sensor: { width: 3040, height: 3040 },
      crop: { width: 2880, height: 2880 },
    });
  });

  it('reads frames smaller than their crop as the whole square, scaled, as on the X5 and the X6', () => {
    expect(unscaledCropOf(infoOf(X5_WINDOW, 2880))).toBeUndefined();
    expect(unscaledCropOf(infoOf(X5_WINDOW, 3840))).toBeUndefined();
    expect(unscaledCropOf(infoOf(X6_WINDOW, 3840))).toBeUndefined();
  });

  it('reads a frame of another shape than its crop as the whole square', () => {
    const halfHeight = { ...infoOf(ONE_X2_WINDOW, 2880), dimension: { width: 2880, height: 1440 } };
    expect(unscaledCropOf(halfHeight)).toBeUndefined();
  });

  it('knows no crop where the info record does not say', () => {
    expect(unscaledCropOf(infoOf(undefined, 2880))).toBeUndefined();
    expect(unscaledCropOf({ windowCrop: ONE_X2_WINDOW, dimension: undefined })).toBeUndefined();
    expect(oneX2CropWith({ sensorWidth: undefined })).toBeUndefined();
    expect(oneX2CropWith({ cropHeight: undefined })).toBeUndefined();
  });

  it('knows no crop the record places off its centre, and takes zero offsets as none', () => {
    expect(oneX2CropWith({ cropOffsetX: 80 })).toBeUndefined();
    expect(oneX2CropWith({ cropOffsetY: 80 })).toBeUndefined();
    expect(oneX2CropWith({ cropOffsetX: 0, cropOffsetY: 0 })).toEqual(oneX2CropWith({}));
  });
});
