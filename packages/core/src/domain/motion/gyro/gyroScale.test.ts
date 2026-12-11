import { beforeAll, describe, expect, it } from 'vitest';

import { FloatGyroSampleLayout } from '../../format/records/gyro/FloatGyroSampleLayout';
import { FLOAT_SAMPLE_SIZE } from '../../format/records/gyro/gyroLayouts';
import { parseGyroRecord, type ParsedGyroRecord } from '../../format/records/gyro/parseGyroRecord';
import { X5_IMU_FRAME } from '../imu/ImuFrame';
import { OrientationTrack } from '../orientation/OrientationTrack';
import { CaptureClock } from '../timing/CaptureClock';
import { microseconds, seconds } from '../../../shared/units/time';

/**
 * An hour of gyro at 1 kHz: the scale the pipeline must handle in one linear pass.
 */
const SAMPLE_COUNT = 3_600_000;
const INTERVAL_MS = 1;
/**
 * A real two-second pause halfway through, which no repair may smooth away.
 */
const GAP_START = 2_000_000;
const GAP_MS = 2000;
const STRAY_INDICES = new Set([5000, 6000, SAMPLE_COUNT - 100]);
const STRAY_OFFSET_MS = 2 ** 30;
const UNWRITTEN_INDICES = [3, 4, 5];
const TAIL_BYTES = 13;

function stampOf(index: number): number {
  let stamp = index * INTERVAL_MS;
  if (index >= GAP_START) stamp += GAP_MS;
  if (STRAY_INDICES.has(index)) stamp += STRAY_OFFSET_MS;
  return stamp;
}

/**
 * A float-layout record of `SAMPLE_COUNT` samples: a few slots left all zero, a few stamps
 * lifted far away, a real pause, and a partial sample at the end. The acceleration's x encodes
 * the sample's index, so a reading parted from its time shows.
 */
function oneHourPayload(): Uint8Array {
  const payload = new Uint8Array(SAMPLE_COUNT * FLOAT_SAMPLE_SIZE + TAIL_BYTES);
  const view = new DataView(payload.buffer);
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    const offset = index * FLOAT_SAMPLE_SIZE;
    view.setBigUint64(offset, BigInt(stampOf(index)), true);
    view.setFloat64(offset + 8, (index % 100) * 0.01, true);
    view.setFloat64(offset + 16, 0.02, true);
    view.setFloat64(offset + 24, 0.98, true);
    view.setFloat64(offset + 32, 0.001, true);
    view.setFloat64(offset + 40, -0.002, true);
    view.setFloat64(offset + 48, 0.003, true);
  }
  for (const index of UNWRITTEN_INDICES) {
    payload.fill(0, index * FLOAT_SAMPLE_SIZE, (index + 1) * FLOAT_SAMPLE_SIZE);
  }
  return payload;
}

describe('the gyro pipeline at one-hour scale', () => {
  let parsed: ParsedGyroRecord;

  beforeAll(() => {
    parsed = parseGyroRecord(oneHourPayload(), new FloatGyroSampleLayout());
  }, 120_000);

  it('mends the strays, drops the unwritten and keeps the real pause', () => {
    expect(parsed.mendedStamps).toBe(STRAY_INDICES.size);
    expect(parsed.unwrittenSamples).toBe(UNWRITTEN_INDICES.length);
    expect(parsed.damagedSamples).toBe(0);
    expect(parsed.strayBytes).toBe(TAIL_BYTES);
    expect(parsed.track.length).toBe(SAMPLE_COUNT - UNWRITTEN_INDICES.length);
    const times = parsed.track.captureTimes;
    const gapAt = GAP_START - UNWRITTEN_INDICES.length;
    expect((times[gapAt] ?? 0) - (times[gapAt - 1] ?? 0)).toBeGreaterThan(GAP_MS * 1000);
  });

  it('never lets the repaired timeline go back', () => {
    const times = parsed.track.captureTimes;
    let firstStepBack = -1;
    for (let index = 1; index < times.length; index += 1) {
      if ((times[index] ?? 0) < (times[index - 1] ?? 0)) {
        firstStepBack = index;
        break;
      }
    }
    expect(firstStepBack).toBe(-1);
  });

  it('keeps every reading with its own stamp', () => {
    const times = parsed.track.captureTimes;
    let firstParted = -1;
    for (let index = 0; index < parsed.track.length; index += 1) {
      const stampMs = (times[index] ?? 0) / 1000;
      if (!Number.isSafeInteger(stampMs) || stampMs >= SAMPLE_COUNT + GAP_MS) continue;
      const original = stampMs < GAP_START ? stampMs : stampMs - GAP_MS;
      const encoded = parsed.track.sampleAt(index).acceleration[0];
      if (Math.abs(encoded - (original % 100) * 0.01) > 1e-5) {
        firstParted = index;
        break;
      }
    }
    expect(firstParted).toBe(-1);
  });

  it('integrates the hour into one orientation per sample, end values held outside', () => {
    const orientations = OrientationTrack.integrate({
      gyro: parsed.track,
      clock: new CaptureClock(microseconds(0)),
      frame: X5_IMU_FRAME,
    });
    expect(orientations.length).toBe(parsed.track.length);
    for (let component = 0; component < 4; component += 1) {
      expect(orientations.orientationAt(seconds(-1))[component]).toBeCloseTo(
        orientations.orientationAt(seconds(0))[component] ?? 0,
        6,
      );
      expect(orientations.orientationAt(seconds(Number.MAX_SAFE_INTEGER))[component]).toBeCloseTo(
        orientations.orientationAt(seconds(7200))[component] ?? 0,
        6,
      );
    }
  }, 120_000);
});
