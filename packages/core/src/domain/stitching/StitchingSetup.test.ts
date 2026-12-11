import { describe, expect, it } from 'vitest';

import {
  buildStitchingSetup,
  lensFrameOrder,
  type CanvasWindow,
  type StitchingSetup,
  type UnscaledCrop,
} from './StitchingSetup';
import { FULL_FRAME, LEFT_HALF, RIGHT_HALF, type LensLayout } from './LensLayout';
import { AS_RECORDED, HLG_TO_SDR_BT709 } from '../colour/DisplayConversion';
import { parseOffsetString } from '../format/calibration/parseOffsetString';
import type { CalibrationSet } from '../optics/LensCalibration';
import { shownAsRecorded } from '../../testing/shownAsRecorded';
import { transformVector } from '../../shared/math/Matrix3';
import {
  ONE_R_LEGACY_CALIBRATION,
  v6CalibrationString,
} from '../../../test/support/calibrationStrings';
import { captureError } from '../../../test/support/errors';
import { OFFICE_CALIBRATION } from '../../../test/support/officeCalibration';

const MULTI_TRACK: LensLayout = {
  kind: 'multi-track',
  sources: [
    { lensIndex: 0, inputIndex: 0, trackIndex: 1, region: FULL_FRAME },
    { lensIndex: 1, inputIndex: 0, trackIndex: 0, region: FULL_FRAME },
  ],
  evidence: [],
};

const PACKED: LensLayout = {
  kind: 'packed',
  sources: [
    { lensIndex: 0, inputIndex: 0, trackIndex: 0, region: LEFT_HALF },
    { lensIndex: 1, inputIndex: 0, trackIndex: 0, region: RIGHT_HALF },
  ],
  evidence: [],
};

const SPLIT_FILES: LensLayout = {
  kind: 'split-files',
  sources: [
    { lensIndex: 0, inputIndex: 0, trackIndex: 0, region: FULL_FRAME },
    { lensIndex: 1, inputIndex: 1, trackIndex: 0, region: FULL_FRAME },
  ],
  evidence: [],
};

/**
 * The ONE X2's window record at 5.7K: its 3040-pixel squares cropped to the 2880 its frames show.
 */
const ONE_X2_CROP: UnscaledCrop = {
  sensor: { width: 3040, height: 3040 },
  crop: { width: 2880, height: 2880 },
};

describe('lensFrameOrder', () => {
  it('lists one frame per distinct track in lens order', () => {
    expect(lensFrameOrder(MULTI_TRACK)).toEqual([
      { inputIndex: 0, trackIndex: 1 },
      { inputIndex: 0, trackIndex: 0 },
    ]);
  });

  it('collapses a packed layout onto one frame', () => {
    expect(lensFrameOrder(PACKED)).toEqual([{ inputIndex: 0, trackIndex: 0 }]);
  });
});

/**
 * The setup of `calibration` on `layout`, every lens shown as recorded.
 */
function setupOn(calibration: CalibrationSet, layout: LensLayout): StitchingSetup {
  return buildStitchingSetup({
    calibration,
    layout,
    displayConversions: shownAsRecorded(layout),
    unscaledCrop: undefined,
  });
}

/**
 * The canvas windows of `calibration`'s lenses on frames that show `unscaledCrop`.
 */
function windowsShowing(calibration: CalibrationSet, unscaledCrop: UnscaledCrop): CanvasWindow[] {
  const setup = buildStitchingSetup({
    calibration,
    layout: MULTI_TRACK,
    displayConversions: shownAsRecorded(MULTI_TRACK),
    unscaledCrop,
  });
  return setup.lenses.map((lens) => lens.window);
}

describe('buildStitchingSetup', () => {
  const calibration = parseOffsetString(OFFICE_CALIBRATION.offsetV3);

  it('maps each lens onto its frame and the whole canvas square holding its principal point', () => {
    const setup = setupOn(calibration, MULTI_TRACK);
    expect(setup.frameSlotCount).toBe(2);
    expect(setup.feather.start).toBeLessThan(setup.feather.end);
    expect(setup.lenses.map((lens) => [lens.lensIndex, lens.frameSlot])).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(setup.lenses[0]?.window).toEqual({ x: 0, y: 0, width: 5376, height: 5376 });
    expect(setup.lenses[1]?.window).toEqual({ x: 5376, y: 0, width: 5376, height: 5376 });
    expect(setup.lenses[0]?.projection.kind).toBe('mei');
    const backLens = setup.lenses[1];
    if (!backLens) throw new Error('no second lens');
    const forwardInLens = transformVector(backLens.rotation, [0, 0, -1]);
    expect(forwardInLens[2]).toBeCloseTo(1, 2);
  });

  describe('on the 6080 by 3040 canvas of the ONE X2 (the ONE R fixture shares it)', () => {
    const oneXShaped = parseOffsetString(ONE_R_LEGACY_CALIBRATION);

    it("shows the ONE X2's crop of each square around the square's own centre", () => {
      expect(windowsShowing(oneXShaped, ONE_X2_CROP)).toEqual([
        { x: 80, y: 80, width: 2880, height: 2880 },
        { x: 3120, y: 80, width: 2880, height: 2880 },
      ]);
    });

    it('places a crop an odd number of pixels smaller than its square half a pixel in', () => {
      const oddCrop = { ...ONE_X2_CROP, crop: { width: 2879, height: 2879 } };
      expect(windowsShowing(oneXShaped, oddCrop)).toEqual([
        { x: 80.5, y: 80.5, width: 2879, height: 2879 },
        { x: 3120.5, y: 80.5, width: 2879, height: 2879 },
      ]);
    });
  });

  it('reads a crop stated against a sensor other than the square as the whole square', () => {
    expect(windowsShowing(calibration, ONE_X2_CROP)).toEqual(
      setupOn(calibration, MULTI_TRACK).lenses.map((lens) => lens.window),
    );
  });

  it('finds each lens of the X6 shape in its 7744-pixel square', () => {
    const x6Shaped = parseOffsetString(v6CalibrationString());
    const setup = setupOn(x6Shaped, MULTI_TRACK);
    expect(setup.lenses.map((lens) => lens.window)).toEqual([
      { x: 0, y: 0, width: 7744, height: 7744 },
      { x: 7744, y: 0, width: 7744, height: 7744 },
    ]);
  });

  it('draws each lens at the radial scale of its calibration', () => {
    const setup = setupOn({ ...calibration, radialScale: 1.5 }, MULTI_TRACK);
    const [lens] = setup.lenses;
    const [model] = calibration.lenses.map((calibrated) => calibrated.model.projection);
    if (lens?.projection.kind !== 'mei' || model?.kind !== 'mei') throw new Error('not Mei');
    expect(lens.projection.focal).toEqual([model.focal[0] * 1.5, model.focal[1] * 1.5]);
    expect(lens.projection.principalPoint).toEqual(model.principalPoint);
  });

  it('gives each file of a split-file pair its own frame', () => {
    const setup = setupOn(calibration, SPLIT_FILES);
    expect(setup.frameSlotCount).toBe(2);
    expect(setup.lenses.map((lens) => lens.frameSlot)).toEqual([0, 1]);
  });

  it('refuses a calibration that lacks a lens the layout needs', () => {
    const [first] = calibration.lenses;
    if (!first) throw new Error('no lens');
    const twice = { ...calibration, lenses: [first, first] };
    expect(captureError(() => setupOn(twice, MULTI_TRACK))).toMatchObject({
      code: 'invalid-calibration',
    });
  });

  it('shares one frame between the halves of a packed layout', () => {
    const setup = setupOn(calibration, PACKED);
    expect(setup.frameSlotCount).toBe(1);
    expect(setup.lenses.map((lens) => [lens.frameSlot, lens.region])).toEqual([
      [0, LEFT_HALF],
      [0, RIGHT_HALF],
    ]);
  });

  it('refuses a layout whose lens count differs from the calibration', () => {
    const oneLens: LensLayout = { ...PACKED, sources: PACKED.sources.slice(0, 1) };
    expect(captureError(() => setupOn(calibration, oneLens))).toMatchObject({
      code: 'unsupported-layout',
    });
  });

  it('exposes the polynomial and legacy calibrations as radial polynomials', () => {
    for (const text of [OFFICE_CALIBRATION.offsetV2, OFFICE_CALIBRATION.offset]) {
      const setup = setupOn(parseOffsetString(text), MULTI_TRACK);
      expect(setup.lenses.every((lens) => lens.projection.kind === 'radial-polynomial')).toBe(true);
    }
  });

  it("shows each lens with its own frame's conversion", () => {
    const setup = buildStitchingSetup({
      calibration,
      layout: SPLIT_FILES,
      displayConversions: [HLG_TO_SDR_BT709, AS_RECORDED],
      unscaledCrop: undefined,
    });
    expect(setup.lenses.map((lens) => lens.displayConversion)).toEqual([
      HLG_TO_SDR_BT709,
      AS_RECORDED,
    ]);
  });

  it("shows both halves of a packed frame with the frame's one conversion", () => {
    const setup = buildStitchingSetup({
      calibration,
      layout: PACKED,
      displayConversions: [HLG_TO_SDR_BT709],
      unscaledCrop: undefined,
    });
    expect(setup.lenses.map((lens) => lens.displayConversion)).toEqual([
      HLG_TO_SDR_BT709,
      HLG_TO_SDR_BT709,
    ]);
  });

  it('refuses conversions that are not one per frame source', () => {
    for (const displayConversions of [[AS_RECORDED], [AS_RECORDED, AS_RECORDED, AS_RECORDED]]) {
      expect(
        captureError(() =>
          buildStitchingSetup({
            calibration,
            layout: MULTI_TRACK,
            displayConversions,
            unscaledCrop: undefined,
          }),
        ),
      ).toMatchObject({ code: 'invariant-violation' });
    }
  });
});
