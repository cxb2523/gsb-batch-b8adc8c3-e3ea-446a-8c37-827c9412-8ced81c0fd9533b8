import { describe, expect, it } from 'vitest';

import { firstFrameCaptureTime, originOfTrimmedClip } from './captureOrigin';
import type { RecordingInfo } from './info/RecordingInfo';
import { FloatGyroSampleLayout } from './records/gyro/FloatGyroSampleLayout';
import { RawGyroSampleLayout } from './records/gyro/RawGyroSampleLayout';
import { microseconds, seconds } from '../../shared/units/time';
import { ExposureRecord } from '../motion/exposure/ExposureRecord';

function infoWith(overrides: Partial<RecordingInfo>): RecordingInfo {
  return {
    serialNumber: undefined,
    model: undefined,
    firmware: undefined,
    calibration: {
      offset: undefined,
      offsetV2: undefined,
      offsetV3: undefined,
      offsetV6: undefined,
    },
    dimension: undefined,
    frameRate: undefined,
    captureMode: undefined,
    firstFrameTimestamp: undefined,
    readoutTime: undefined,
    windowCrop: undefined,
    gyroOffset: undefined,
    gyroType: undefined,
    isRawGyro: undefined,
    preferredFrameTimeSource: undefined,
    sensorRanges: undefined,
    fileLayout: undefined,
    trackOrder: undefined,
    ...overrides,
  };
}

describe('firstFrameCaptureTime', () => {
  it('reads microseconds when the gyro record uses the raw layout', () => {
    const info = infoWith({ firstFrameTimestamp: 500 });
    expect(firstFrameCaptureTime(info, new RawGyroSampleLayout())).toBe(500);
  });

  it('reads milliseconds when the gyro record uses the float layout', () => {
    const info = infoWith({ firstFrameTimestamp: 500 });
    expect(firstFrameCaptureTime(info, new FloatGyroSampleLayout())).toBe(500_000);
  });

  it('reads microseconds for a camera without a gyro layout', () => {
    expect(firstFrameCaptureTime(infoWith({ firstFrameTimestamp: 500 }), undefined)).toBe(500);
  });

  it('knows nothing when the info record does not say', () => {
    expect(firstFrameCaptureTime(infoWith({}), new RawGyroSampleLayout())).toBeUndefined();
  });
});

/**
 * Entries a frame apart at 30 fps, stamped in whole milliseconds as a float-layout camera's are.
 */
const ENTRIES = new ExposureRecord(
  Float64Array.from([1_000_000, 1_033_000, 1_066_000, 1_100_000, 1_133_000]),
  Float64Array.from([0.002, 0.002, 0.002, 0.002, 0.002]),
);
const FRAME_DURATION = seconds(1 / 30);

describe('originOfTrimmedClip', () => {
  it("starts a clip at the exposure of its cut, counted from the entry stamped at the original's first frame", () => {
    const timing = { exposure: ENTRIES, frameDuration: FRAME_DURATION };
    expect(originOfTrimmedClip(microseconds(1_033_000), { startFrame: 2 }, timing)).toBe(1_100_000);
  });

  it("moves the original's first frame on by the record's spacing where no entry is stamped at it", () => {
    const timing = { exposure: ENTRIES, frameDuration: FRAME_DURATION };
    expect(originOfTrimmedClip(microseconds(1_020_000), { startFrame: 2 }, timing)).toBe(1_087_000);
    const withoutDuration = { exposure: ENTRIES, frameDuration: undefined };
    expect(originOfTrimmedClip(microseconds(1_020_000), { startFrame: 2 }, withoutDuration)).toBe(
      1_087_000,
    );
  });
});
