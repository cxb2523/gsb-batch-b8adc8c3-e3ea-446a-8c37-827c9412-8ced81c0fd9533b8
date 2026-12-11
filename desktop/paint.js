// One paint of the hidden output page: the frame Chromium drew, as a texture on the GPU,
// handed to each place it goes and then let go. Kept apart from the binding, so that it can
// be checked with stand-ins.
//
// `sinks` holds:
// - `stopped`: set once output is being torn down; a late paint is only let go;
// - `size`: the output size, `{ width, height }`; a paint still at an old size is only let go;
// - `projector(info)`: forwards the frame to the projector window, or null;
// - `sender.send(info)`: sends it to Syphon or Spout;
// - `preview(info)`: the preview's own step for a frame, or null;
// - `onFrame()`: told that a frame went out;
// - `onSkip(why, size)`: told of a paint that could not be used, and why; one at another
//   size than the output's comes with that size, `{ width, height }`;
// - `report(sink, error)`: told when a sink throws, once until it next works.
//
// The texture is released whatever happens, since Chromium holds every frame until it is,
// and a throw here would reach Electron's error dialog, which keeps the app from quitting.

const STEPS = ['projector', 'sender', 'preview', 'onFrame'];

// A sink that keeps throwing is reported once, not on every frame; one that works again
// and then fails is reported again.
function attempt(sinks, name, run) {
  sinks.reported ??= new Set();
  try {
    run();
    sinks.reported.delete(name);
  } catch (error) {
    if (sinks.reported.has(name)) return;
    sinks.reported.add(name);
    try {
      sinks.report?.(name, error);
    } catch {
      // A report that fails has nowhere else to go.
    }
  }
}

// Tells of a paint that was not used. A throw here must not reach the paint.
function skipped(sinks, why, size) {
  try {
    sinks.onSkip?.(why, size);
  } catch {
    // Nothing depends on this being heard.
  }
}

export function paintStep(sinks, event) {
  const texture = event?.texture;
  if (!texture) {
    if (event && !sinks.stopped) skipped(sinks, 'with no texture');
    return;
  }
  try {
    if (sinks.stopped) return;
    const info = texture.textureInfo;
    const { width, height } = info?.codedSize ?? {};
    if (width !== sinks.size.width || height !== sinks.size.height) {
      skipped(sinks, `at ${width}×${height}`, { width, height });
      return;
    }
    const run = {
      projector: () => sinks.projector?.(info),
      sender: () => sinks.sender?.send(info),
      preview: () => sinks.preview?.(info),
      onFrame: () => sinks.onFrame?.(),
    };
    for (const name of STEPS) attempt(sinks, name, run[name]);
  } finally {
    attempt(sinks, 'release', () => texture.release());
  }
}
