import type { RecordingInfo, WindowCrop } from './info/RecordingInfo';
import type { UnscaledCrop } from '../stitching/StitchingSetup';

/**
 * The crop of each lens's sensor area that its encoded frame shows at full scale: where the info
 * record's lens dimension is exactly its window crop, as on the ONE X2, which crops its
 * 3040-pixel squares to 2880 and encodes 2880-pixel frames (ADR 0014, amended). Every other
 * recording seen encodes frames smaller than its crop, its whole square scaled, and has none. A
 * crop the record places off its centre has none either: nothing has shown what such offsets mean.
 */
export function unscaledCropOf(
  info: Pick<RecordingInfo, 'windowCrop' | 'dimension'>,
): UnscaledCrop | undefined {
  const { windowCrop, dimension } = info;
  if (windowCrop === undefined || dimension === undefined || isOffCentre(windowCrop)) {
    return undefined;
  }
  const { sensorWidth, sensorHeight, cropWidth, cropHeight } = windowCrop;
  if (sensorWidth === undefined || sensorHeight === undefined) return undefined;
  const isFrameTheCrop = dimension.width === cropWidth && dimension.height === cropHeight;
  return isFrameTheCrop
    ? {
        sensor: { width: sensorWidth, height: sensorHeight },
        crop: { width: cropWidth, height: cropHeight },
      }
    : undefined;
}

function isOffCentre(windowCrop: WindowCrop): boolean {
  return (windowCrop.cropOffsetX ?? 0) !== 0 || (windowCrop.cropOffsetY ?? 0) !== 0;
}
