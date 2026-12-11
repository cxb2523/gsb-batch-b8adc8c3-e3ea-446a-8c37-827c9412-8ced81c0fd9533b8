// Output mode's picture: a hidden page that draws pulsr at the output size, offscreen, and
// hands every frame it draws to Syphon (on a Mac) or Spout (on Windows) as "pulsr", for VJ
// software and other apps on this computer to take. The frames stay on the GPU: Chromium
// shares each one as a texture, which the binding passes on without copying it.
//
// It also gives the desk a small copy of each frame to show (the sender's own preview,
// made on the GPU beside the send), turns the hidden page's camera from the desk's
// pointer, and says when the picture stops going out.
//
// The picture can also be shown on a projector: a window of its own, full screen on
// another display, that is handed each full-size frame as a texture and shows nothing
// else. Keys pressed on it are passed to the desk.

import { oneOfAName, senderName } from './mode.js';
import { paintStep } from './paint.js';

// The name other software lists the picture under.
export const NAME = 'pulsr';
// Frames a second drawn and sent.
export const FRAME_RATE = 60;
// The most the desk's preview may be, in pixels; the picture is fitted inside it. Spout's
// sender makes its preview by halving the picture, so there it is the smallest halving
// that still covers these, which for some sizes is larger: the real size comes with each.
export const PREVIEW_WIDTH = 960;
export const PREVIEW_HEIGHT = 540;
// Milliseconds with no frame before the picture counts as stalled.
export const STALL_MS = 1000;
// Milliseconds a page that has just loaded may take to draw its first frame.
export const FIRST_FRAME_MS = 10000;
// Milliseconds between checks on whether frames are going out.
export const CHECK_MS = 250;
// Milliseconds over which the frame rate is measured.
export const RATE_MS = 1000;
// The most frames forwarded to the projector that may be pending at once. A frame that
// comes while that many are still on their way is not forwarded, so a projector that
// stalls skips ahead to a newer frame instead of piling them up, each holding a texture.
export const FORWARDS_IN_FLIGHT = 2;
// The furthest, in pixels each way, a window or a paint may be from the output size and
// still be taken for the system's rounding, which the window's size is then corrected for.
// Anything further off is something else, such as a paint still at the size before a change.
export const FIT_REACH = 8;
// The most corrections made from paints before a frame goes out, and the milliseconds
// left between them, for the paints at the corrected size to start coming.
export const FIT_TRIES = 8;
export const FIT_MS = 300;
// The most corrections made at once from the size the window says it is.
const FIT_AT_ONCE = 3;
// The level the projector's window is kept at: above the menu bar and the Dock of its
// display, or the taskbar, so that it fills the whole screen.
const PROJECTOR_LEVEL = 'screen-saver';

// The mouse buttons, by the number a pointer event gives them.
const BUTTONS = ['left', 'middle', 'right'];
// Failures that last until a frame goes out again; any other is replaced by a newer one.
const LASTING = new Set(['crashed', 'sender']);

// The displays a projector may be opened on: every one of `all` (Electron's displays) but
// the one the desk is on, so that the projector, full screen, never covers the desk.
export function displaysFor(all, deskDisplayId) {
  return all.filter(({ id }) => id !== deskDisplayId).map(({ id, label }) => ({ id, label }));
}

// `bridge` is the loaded binding, with `forwardSharedTexture` for the projector; `size` is
// a listed output size; `url` is the page to show; `preload` the script it and the
// projector run with, and `additionalArguments` what that script is told. `projectorUrl`
// is the projector's page, `screen` and `powerSaveBlocker` Electron's, and
// `onProjectorKey({ key, code, shiftKey })` is handed each key pressed on the projector.
// `report(kind, detail)` hears of each failure as it starts, with these kinds:
// - 'sender': Syphon or Spout would not take a frame;
// - 'crashed': the hidden page's renderer has gone;
// - 'stalled': no frame for more than STALL_MS;
// - 'dropping': frames arrive but none goes out, with the binding's reasons;
// - 'resumed': frames are going out again;
// - 'projector': the projector has closed of itself, with why ('display gone').
// `onPreview({ width, height, data })` is handed each preview, tightly packed RGBA.
//
// Throws, having made nothing, when a sender cannot be made.
export function createOutput({
  BrowserWindow, bridge, size, preload, url, report, onPreview, additionalArguments = [],
  projectorUrl, screen, powerSaveBlocker, onProjectorKey,
}) {
  const { TextureSender, sendTextureFromPaintEvent, forwardSharedTexture } = bridge;
  let failure = null;
  // What has arrived and what has gone out since the frame rate was last measured.
  let arrived = 0;
  let sent = 0;
  let dropped = 0;
  const reasons = new Set();
  let measuredAt = Date.now();
  let fps = 0;
  // When the last frame arrived, and when the page last finished loading.
  let frameAt = null;
  let loadedAt = null;
  // The paints that could not be used since a frame last went out: how many, and why the
  // last one could not.
  let skips = 0;
  let skipWhy = '';
  // The size the hidden window is asked to be, which is the output size unless the system
  // makes the window another size than it is asked for; how many times that has been
  // corrected from paints since a frame last went out, and when it was last set.
  let asked = { ...size };
  let fits = 0;
  let fitAt = 0;
  // The mouse button held down in a drag from the desk.
  let held = null;
  // The projector while it is open: its window, the display it is on, its power save
  // blocker, the forwards to it still pending, whether its page has loaded, and the frames
  // a second it last said it presented.
  let projector = null;

  function fail(kind, detail = '') {
    if (failure?.kind === kind || LASTING.has(failure?.kind)) return;
    failure = { kind, detail };
    report?.(kind, detail);
  }

  function recover() {
    if (!failure) return;
    failure = null;
    report?.('resumed', '');
  }

  // A sender at `next`, with its preview tap, ready to send each frame through the binding.
  function makeSender(next) {
    const native = new TextureSender(NAME, next.width, next.height);
    try {
      native.setPreview(PREVIEW_WIDTH, PREVIEW_HEIGHT, (frame) => {
        if (sinks?.stopped) return;
        try {
          onPreview?.({ width: frame.width, height: frame.height, data: frame.data });
        } catch (error) {
          console.warn(`pulsr: the preview could not be passed on: ${error.message}`);
        }
      });
    } catch (error) {
      // Without the tap the desk shows no picture, but the output goes on.
      console.warn(`pulsr: no preview: ${error.message}`);
    }
    return {
      native,
      send(info) {
        const defect = sendTextureFromPaintEvent(native, info);
        if (defect) {
          dropped += 1;
          reasons.add(defect.reason);
          return;
        }
        sent += 1;
        recover();
      },
    };
  }

  // Stops a sender that is no longer wanted. One that throws as it stops is reported as the
  // sender's failure, and holds up nothing else: whatever was being taken down still is.
  function stopSender(old) {
    try {
      old.native.stop();
    } catch (error) {
      console.warn(`pulsr: the ${senderName(process.platform)} sender would not stop: ${error.message}`);
      fail('sender', `the sender would not stop (${error.message})`);
    }
  }

  // Hands the frame on to the projector, unless too many are already on their way. The
  // texture is imported before this returns, so it may be released straight after.
  function forward(info) {
    const shown = projector;
    if (!shown?.ready || shown.pending >= FORWARDS_IN_FLIGHT) return;
    shown.pending += 1;
    forwardSharedTexture(info, shown.window.webContents).finally(() => {
      shown.pending -= 1;
    });
  }

  let sinks = null;
  let sender = makeSender(size);
  sinks = {
    stopped: false,
    size,
    projector: forward,
    sender,
    // The preview is made by the sender, in the same GPU work as the send: nothing more to
    // do for it here.
    preview: null,
    onFrame: () => {
      frameAt = Date.now();
      arrived += 1;
      skips = 0;
      fits = 0;
    },
    onSkip: (why, painted) => {
      skips += 1;
      skipWhy = why;
      // A paint a little off the output size: the window is not the size it was asked to
      // be, and is asked again for as much less or more.
      if (!painted || fits >= FIT_TRIES || Date.now() - fitAt < FIT_MS) return;
      if (correct(painted)) fits += 1;
    },
    report: (sink, error) => {
      if (sink === 'sender') fail('sender', error.message);
      else console.warn(`pulsr: the output's ${sink} failed: ${error.message}`);
    },
  };

  const window = new BrowserWindow({
    width: size.width,
    height: size.height,
    show: false,
    // The page is painted at the size of the whole window, its frame included. On Windows
    // a frame, and the border a frameless window keeps for resizing, add to that size by
    // an amount that depends on the display's scale: at 150% a window asked to be
    // 1920x1080 is 1922x1081, and none of its frames is the output's. With neither, the
    // window is exactly the size it is set to.
    frame: false,
    thickFrame: false,
    title: NAME,
    backgroundColor: '#000000',
    webPreferences: {
      preload,
      offscreen: { useSharedTexture: true, deviceScaleFactor: 1 },
      // Hidden, the page would otherwise be slowed down as a background page is.
      backgroundThrottling: false,
      additionalArguments,
    },
  });
  // Asks the window for a size that makes up for how far `got`, the size it or one of its
  // paints came out at, is from the output's. Says whether it asked.
  function correct(got) {
    if (window.isDestroyed()) return false;
    const wide = sinks.size.width - got.width;
    const high = sinks.size.height - got.height;
    if ((wide === 0 && high === 0) || Math.abs(wide) > FIT_REACH || Math.abs(high) > FIT_REACH) return false;
    asked = { width: asked.width + wide, height: asked.height + high };
    window.setSize(asked.width, asked.height);
    fitAt = Date.now();
    return true;
  }

  // Makes the window the size `next`, so that the page is painted at it.
  //
  // Windows makes no window larger than the screen has room for, whatever size is asked
  // for, though it lets one be set larger afterwards: a window left as made would draw at
  // its own size, and none of its frames would be the output's. At some display scales it
  // also rounds a window's size to a pixel or two more than was asked, so the size the
  // window says it has is checked, and the window asked again for that much less. Where
  // the paints still come at another size, they correct it in the same way (`onSkip`).
  function resize(next) {
    asked = { ...next };
    fits = 0;
    const made = window.getBounds();
    if (made.width !== next.width || made.height !== next.height) window.setSize(next.width, next.height);
    for (let tries = 0; tries < FIT_AT_ONCE && correct(window.getBounds()); tries += 1);
  }
  resize(size);
  const page = window.webContents;
  page.setFrameRate(FRAME_RATE);
  page.on('paint', (event) => paintStep(sinks, event));
  page.on('did-finish-load', () => {
    loadedAt = Date.now();
  });
  page.on('render-process-gone', (_event, details) => fail('crashed', details?.reason ?? ''));

  // What became of the paints while no frame went out, for the report of a stall: a page
  // that draws at another size than the output's, or without a texture, sends nothing.
  function unused() {
    if (skips === 0) return 'the page painted nothing';
    const { width, height } = window.isDestroyed() ? {} : window.getBounds();
    const displays = (screen?.getAllDisplays?.() ?? []).map((display) => {
      const { width: wide, height: high } = display.size ?? display.bounds ?? {};
      return `${wide}×${high} at ${Math.round((display.scaleFactor ?? 1) * 100)}%`;
    });
    const on = displays.length ? `, on ${displays.length === 1 ? 'a display' : 'displays'} of ${displays.join(' and ')}` : '';
    return `${skips} paints came ${skipWhy}, for an output of ${sinks.size.width}×${sinks.size.height} from a window of ${width}×${height} asked to be ${asked.width}×${asked.height}${on}`;
  }

  // Whether frames are going out, and how fast.
  const checking = setInterval(() => {
    if (sinks.stopped) return;
    const now = Date.now();
    const since = frameAt ?? loadedAt;
    const allowed = frameAt === null ? FIRST_FRAME_MS : STALL_MS;
    if (since !== null && now - since > allowed) fail('stalled', `no frame for ${((now - since) / 1000).toFixed(1)} s: ${unused()}`);
    if (now - measuredAt < RATE_MS) return;
    // Only frames the sender took count, not paints.
    fps = Math.round((sent * 1000) / (now - measuredAt));
    if (sent === 0 && (dropped > 0 || arrived > 0)) fail('dropping', [...reasons].join(', ') || 'no frame was sent');
    arrived = 0;
    sent = 0;
    dropped = 0;
    reasons.clear();
    measuredAt = now;
  }, CHECK_MS);
  checking.unref?.();

  window.loadURL(url);

  // What the projector holds is let go once its window has gone, however it went.
  function forget(shown) {
    if (shown.blocker !== null) powerSaveBlocker.stop(shown.blocker);
    shown.blocker = null;
    if (projector === shown) projector = null;
  }

  function closeProjector() {
    const shown = projector;
    if (!shown) return;
    if (!shown.window.isDestroyed()) shown.window.destroy();
    forget(shown);
  }

  // A display that goes away takes its projector with it; the output carries on.
  const removed = (_event, display) => {
    if (!projector || display?.id !== projector.display.id) return;
    closeProjector();
    report?.('projector', 'display gone');
  };
  screen?.on('display-removed', removed);

  // The projector, full screen on `display` (one of Electron's), in place of any that is open.
  function openProjector(display) {
    closeProjector();
    const { x, y, width, height } = display.bounds;
    const shownWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      hasShadow: false,
      enableLargerThanScreen: true,
      show: false,
      title: `${NAME} projector`,
      backgroundColor: '#000000',
      webPreferences: { preload, backgroundThrottling: false, additionalArguments },
    });
    // A borderless window over the whole display rather than macOS's own full screen, which
    // gives the window a space of its own and, where displays share their spaces, blanks
    // every other display, the desk's among them.
    shownWindow.setAlwaysOnTop(true, PROJECTOR_LEVEL);
    const shown = {
      window: shownWindow,
      display: { id: display.id, label: display.label },
      blocker: powerSaveBlocker.start('prevent-display-sleep'),
      pending: 0,
      ready: false,
      fps: 0,
    };
    projector = shown;
    const contents = shownWindow.webContents;
    // Frames are forwarded only once the page is there to take them.
    contents.on('did-finish-load', () => {
      shown.ready = true;
    });
    // The projector takes no keys of its own: each press goes to the desk, once, however
    // long it is held. Shortcuts with a modifier stay the app's, so that cmd+W closes it.
    contents.on('before-input-event', (event, input) => {
      if (input.meta || input.control || input.alt) return;
      event.preventDefault();
      if (input.type !== 'keyDown' || input.isAutoRepeat) return;
      onProjectorKey?.({ key: input.key, code: input.code, shiftKey: input.shift });
    });
    // How many frames a second the projector put on its screen.
    contents.on('ipc-message', (_event, channel, rate) => {
      if (channel === 'projector:rate' && Number.isFinite(rate) && rate >= 0) shown.fps = Math.round(rate);
    });
    shownWindow.on('closed', () => forget(shown));
    shownWindow.once('ready-to-show', () => shownWindow.show());
    shownWindow.loadURL(projectorUrl);
  }

  return {
    window,

    // Opens the projector on `display`, one of Electron's displays, or closes it for null.
    projector(display) {
      if (sinks.stopped) return;
      if (display) openProjector(display);
      else closeProjector();
    },

    // Sends at `next` from now on: a new sender, the window at the new size, and paints at
    // the old one let go. Resolves to { ok }, or { ok: false, why } where a sender cannot be
    // made at the new size, in which case everything stays at the old one.
    resize(next) {
      if (sinks.stopped || (next.width === sinks.size.width && next.height === sinks.size.height)) return { ok: true };
      // The new sender is made before the old one stops, so that a size that is refused
      // leaves the old one sending. Where a name can only be listed once that cannot be:
      // the new one would go out under another name, so there the old one stops first, and
      // one like it is made again if the size is refused.
      const stopFirst = oneOfAName(process.platform);
      const old = sender;
      const use = (one) => {
        sender = one;
        sinks.sender = one;
      };
      if (stopFirst) stopSender(old);
      let made;
      try {
        made = makeSender(next);
      } catch (error) {
        if (stopFirst) {
          try {
            use(makeSender(sinks.size));
          } catch (again) {
            fail('sender', `no sender could be started again (${again.message})`);
          }
        }
        return { ok: false, why: error.message };
      }
      use(made);
      sinks.size = next;
      if (!window.isDestroyed()) {
        resize(next);
        // Paints at the old size may still come for a moment, and say nothing of the new.
        fitAt = Date.now();
      }
      if (!stopFirst) stopSender(old);
      return { ok: true };
    },

    // Replays a pointer or wheel event from the desk's preview on the hidden page, where the
    // page's own camera controls take it as they take a real mouse. `type` is 'down',
    // 'move', 'up' or 'wheel'; `x` and `y` are shares, 0 to 1, of the picture's width and
    // height; `button` is a pointer event's (0 left, 1 middle, 2 right); and the deltas are
    // a wheel event's own.
    drag({ type, x, y, button, deltaX = 0, deltaY = 0 } = {}) {
      if (sinks.stopped || window.isDestroyed() || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const at = { x: Math.round(x * sinks.size.width), y: Math.round(y * sinks.size.height) };
      if (type === 'down') {
        held = BUTTONS[button] ?? 'left';
        page.sendInputEvent({ type: 'mouseDown', ...at, button: held, clickCount: 1 });
      } else if (type === 'up') {
        page.sendInputEvent({ type: 'mouseUp', ...at, button: held ?? BUTTONS[button] ?? 'left', clickCount: 1 });
        held = null;
      } else if (type === 'move') {
        page.sendInputEvent({ type: 'mouseMove', ...at, modifiers: held ? [`${held}ButtonDown`] : [] });
      } else if (type === 'wheel' && Number.isFinite(deltaX) && Number.isFinite(deltaY)) {
        // Electron's wheel runs the other way to the page's: a page's +120 is sent as -120.
        page.sendInputEvent({ type: 'mouseWheel', ...at, deltaX: -deltaX, deltaY: -deltaY, canScroll: true });
      }
    },

    // What the desk shows of the output.
    facts() {
      return {
        size: { name: sinks.size.name, width: sinks.size.width, height: sinks.size.height },
        name: NAME,
        fps,
        projector: projector ? { ...projector.display, fps: projector.fps } : null,
        failure,
      };
    },

    // In this order, so that nothing reaches a stopped sender: no more frames are taken,
    // the projector and the page go, then the sender.
    stop() {
      if (sinks.stopped) return;
      sinks.stopped = true;
      clearInterval(checking);
      screen?.removeListener('display-removed', removed);
      closeProjector();
      if (!window.isDestroyed()) window.destroy();
      stopSender(sender);
    },
  };
}
