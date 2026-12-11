// The sizes the picture can be sent out at, in pixels, in the order the desk lists them:
// the common video sizes, and a tall one for phone screens and portrait displays.

export const OUTPUT_SIZES = [
  [1280, 720],
  [1920, 1080],
  [2560, 1440],
  [3840, 2160],
  [1080, 1920],
].map(([width, height]) => ({ name: `${width}x${height}`, width, height }));

export const DEFAULT_SIZE = OUTPUT_SIZES[1];

// The listed size with this name, such as "1920x1080", or the default for anything else.
export const sizeOf = (text) => OUTPUT_SIZES.find((size) => size.name === text) ?? DEFAULT_SIZE;
