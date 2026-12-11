// What the page can ask of the desktop app: to listen for OSC messages on a port, to stop,
// to be handed each message that arrives, and to be told the addresses this computer has
// on its networks, which a sender needs; to keep a recorded take; and, in output mode, what
// the hidden output page, the desk and the projector need of each other and of the app.
// Loaded before the page, in a world of its own; the page sees only `pulsrDesktop` below.
const { contextBridge, ipcRenderer, sharedTexture } = require('electron');

// The message a channel to the other output-mode page arrives under, in the page's world.
const LINK = 'pulsr:link';

// Which mode the app is in, read from the page's own address: the hidden output page
// (`?output`), the desk and the projector are output mode's; the plain page is the single
// window's.
const here = new URL(location.href);
const projector = here.pathname === '/projector.html';
const mode = here.searchParams.has('output') || here.pathname === '/desk.html' || projector ? 'output' : 'single';

// The projector is handed each frame of the picture as a texture shared from the output.
// The receiver is set at once, before the page has loaded, since a frame that finds none
// set is lost; until the page asks for them, frames are let go unseen. Each frame is the
// page's until the promise its handler returns settles, and is then let go.
let drawFrame = null;
if (projector) {
  sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture: imported }) => {
    const frame = imported.getVideoFrame();
    try {
      await drawFrame?.(frame);
    } catch (error) {
      console.warn(`pulsr: a frame could not be shown: ${error?.message ?? error}`);
    } finally {
      frame.close();
      // Let go after this turn, once nothing in it can still be using the texture.
      setTimeout(() => imported.release(), 0);
    }
  });
}

// The last notice the app sent, kept for a page that asks for it after it arrived.
let notice = null;
const noticeHandlers = [];
ipcRenderer.on('notice', (_event, text) => {
  notice = text;
  for (const handler of noticeHandlers) handler(text);
});

const api = {
  mode,
  // Whether this system can open output mode.
  outputOffered: process.argv.includes('--pulsr-output-offered'),

  // Resolves to { ok, port }, or { ok: false, why }.
  listenOsc: (port) => ipcRenderer.invoke('osc:listen', port),
  closeOsc: () => ipcRenderer.invoke('osc:close'),
  // `handler` is called with each message: { address, args }.
  onOsc: (handler) => {
    ipcRenderer.on('osc', (_event, message) => handler(message));
  },
  // Resolves to a list of addresses such as "192.168.1.20", empty with no network.
  addresses: () => ipcRenderer.invoke('osc:addresses'),
  // Keeps a recorded take, { bytes, name, ending, text }, in the videos folder. Resolves to
  // { ok, path }, or { ok: false, why }.
  saveTake: (take) => ipcRenderer.invoke('take:save', take),

  // Switches the app to `mode`, 'single' or 'output', opening on `fragment` (the look, as a
  // link's fragment) with `sound`: { route: 'system' }, { route: 'mic', input: id }, or null.
  // From the desk it asks the output page for those first. Resolves to { ok } or
  // { ok: false, why }.
  switchMode: ({ mode: to, fragment = '', sound = null } = {}) => ipcRenderer.invoke('mode:switch', { mode: to, fragment, sound }),
  // `handler` is called with { mode } when the app is about to switch to that mode, and
  // answers through switchMode with the look and the sound.
  onSwitchAsked: (handler) => {
    ipcRenderer.on('mode:ask', (_event, ask) => handler(ask));
  },
  // `handler` is called with a text saying why something the app tried did not happen,
  // such as output mode not starting. A notice that came first is handed over at once.
  onNotice: (handler) => {
    noticeHandlers.push(handler);
    if (notice !== null) handler(notice);
  },

  // The desk's pointer on its preview, for the hidden page's camera: { type, x, y, button,
  // deltaX, deltaY }, with `type` 'down', 'move', 'up' or 'wheel', `x` and `y` shares from
  // 0 to 1 of the picture, `button` a pointer event's and the deltas a wheel event's.
  drag: (event) => ipcRenderer.send('output:drag', event),
  // `handler` is called every second, and on any change, with the output's facts:
  // { size: { name, width, height }, name, fps, projector, failure, graphics, adapter },
  // with `graphics` the graphics adapters in a line and `adapter` the one Windows is asked
  // for (0, 1 or 2), or null where there is no choice to make.
  onFacts: (handler) => {
    ipcRenderer.on('facts', (_event, facts) => handler(facts));
  },
  // `handler` is called with each preview of the picture: { width, height, data }, the data
  // tightly packed RGBA.
  onPreview: (handler) => {
    ipcRenderer.on('preview', (_event, frame) => handler(frame));
  },
  // Changes the output: `size` is one of the listed sizes' names, such as "1920x1080", and
  // `projector` a display's id to open the projector on, or null to close it. Resolves to
  // { ok } or { ok: false, why }.
  setOutput: ({ size, projector } = {}) => ipcRenderer.invoke('output:set', { size, projector }),
  // Asks Windows to run the app on another graphics adapter, and starts the app again so
  // that it does: `preference` is 0 (Windows decides), 1 (power saving) or 2 (high
  // performance). Resolves to { ok } or { ok: false, why }.
  setAdapter: (preference) => ipcRenderer.invoke('adapter:set', preference),
  // Resolves to the displays the projector may be opened on, [{ id, label }]: every one
  // but the desk's.
  displays: () => ipcRenderer.invoke('output:displays'),
  // `handler` is called with those displays again whenever they change.
  onDisplays: (handler) => {
    ipcRenderer.on('displays', (_event, displays) => handler(displays));
  },
  // `handler` is called with each key pressed on the projector, { key, code, shiftKey },
  // for the desk to do as if it had been pressed there.
  onProjectorKey: (handler) => {
    ipcRenderer.on('projector:key', (_event, press) => handler(press));
  },
  // Makes the hidden output page again, after it has crashed or stalled.
  restartOutput: () => ipcRenderer.invoke('output:restart'),
  // From the output page: the look, as a link's fragment, and the sound it would carry
  // across a switch of mode (or the test signal), for a restart after a crash to open on.
  keepLook: ({ fragment = '', sound = null } = {}) => ipcRenderer.send('output:look', { fragment, sound }),
};

// What only the projector's page is given.
if (projector) {
  // `handler` is called with each frame, a VideoFrame, and returns a promise that settles
  // once it is done with it. The VideoFrame is the page's own copy, which it closes.
  api.onFrame = (handler) => {
    drawFrame = handler;
  };
  // Tells the app how many frames a second the projector has put on its screen.
  api.presented = (rate) => ipcRenderer.send('projector:rate', rate);
}

// The channel between the output page and the desk is a MessagePort, which cannot cross
// from this world into the page's as an argument. So `pulsrDesktop` is put together in the
// page's own world, with an `onLink` there that hears the port posted to the window.
//
// `executeInMainWorld` is still experimental in Electron. Where it is missing or fails, the
// page is given the same API the plain way, without `onLink`, which only output mode's
// pages use: the single window works as it always has.
try {
  if (typeof contextBridge.executeInMainWorld !== 'function') throw new Error('contextBridge.executeInMainWorld is missing');
  contextBridge.executeInMainWorld({
    func: (bridged, message) => {
      let port = null;
      const handlers = [];
      window.addEventListener('message', (event) => {
        if (event.source !== window || event.data !== message || !event.ports?.[0]) return;
        port = event.ports[0];
        for (const handler of handlers) handler(port);
      });
      const desktop = Object.freeze({
        ...bridged,
        // `handler` is called with the MessagePort to the other page, now if there is one,
        // and again with a new one whenever either page loads again.
        onLink(handler) {
          handlers.push(handler);
          if (port) handler(port);
        },
      });
      // Fixed in place, as an exposed API would be.
      Object.defineProperty(window, 'pulsrDesktop', { value: desktop, enumerable: true });
    },
    args: [api, LINK],
  });
} catch (error) {
  console.warn(`pulsr: the desktop API is exposed without the output link: ${error?.message ?? error}`);
  contextBridge.exposeInMainWorld('pulsrDesktop', api);
}

ipcRenderer.on('link', (event) => window.postMessage(LINK, '*', event.ports));
