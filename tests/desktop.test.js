import dgram from 'node:dgram';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, expect, test, vi } from 'vitest';
import { MODE_FILE, offered, readMode, writeMode } from '../desktop/mode.js';
import { listenOsc } from '../desktop/osc.js';
import { displaysFor, FIT_MS, FIT_TRIES } from '../desktop/output.js';
import { paintStep } from '../desktop/paint.js';
import { DEFAULT_SIZE, OUTPUT_SIZES, sizeOf } from '../desktop/sizes.js';

// Electron's main-process modules, stood in for: enough for the app's main script to run
// and for a test to see what it set up, with no window and no browser. `bridge` is how the
// Syphon or Spout binding behaves: 'works', 'throws' (it cannot be loaded) or 'refuses' (it loads,
// but a sender cannot be made).
function electron(options = {}) {
  const { packaged = true, alone = true, bridge = 'works' } = options;
  const seen = {
    quits: 0, relaunches: 0, preference: options.preference ?? 0, preferences: [], served: [], loaded: [], opened: [], boxes: [], visited: [], answer: 1, requests: 0, forward: null, windows: [], app: {}, ipc: {}, permissions: null, displayMedia: null,
    userData: options.userData ?? mkdtempSync(path.join(tmpdir(), 'pulsr-desktop-')), bridgeLoaded: false, senders: [], sent: [], defect: null, throwing: false, refused: options.refused ?? [], room: options.room ?? null, swell: options.swell ?? null, channels: [], menu: null,
    // The displays attached, the power save blockers started, and the frames forwarded to
    // the projector, each with the function that settles it.
    displays: options.displays ?? [BUILT_IN], blockers: [], forwards: [],
  };
  // Events are kept by name, so that a test can fire them as Electron would.
  class Emitter {
    constructor() {
      this.handlers = {};
    }
    on(name, handler) {
      (this.handlers[name] ??= []).push(handler);
      return this;
    }
    once(name, handler) {
      return this.on(name, handler);
    }
    emit(name, ...args) {
      for (const handler of this.handlers[name] ?? []) handler(...args);
    }
    removeListener(name, handler) {
      this.handlers[name] = (this.handlers[name] ?? []).filter((kept) => kept !== handler);
      return this;
    }
  }
  class WebContents extends Emitter {
    constructor(window) {
      super();
      this.window = window;
      this.sent = [];
      this.posted = [];
      this.inputs = [];
      this.frameRate = null;
    }
    setWindowOpenHandler() {}
    send(channel, message) {
      this.sent.push([channel, message]);
    }
    postMessage(channel, message, ports) {
      this.posted.push([channel, ports]);
    }
    setFrameRate(rate) {
      this.frameRate = rate;
    }
    sendInputEvent(event) {
      this.inputs.push(event);
    }
    executeJavaScript(code, userGesture = false) {
      this.scripts = [...(this.scripts ?? []), { code, userGesture }];
      return Promise.resolve();
    }
    isDestroyed() {
      return this.window.destroyed;
    }
  }
  class BrowserWindow extends Emitter {
    static getAllWindows() {
      return seen.windows.filter((window) => !window.destroyed);
    }
    constructor(options) {
      super();
      this.options = options;
      // Windows makes no window larger than the screen has room for, though one can be set
      // larger afterwards: `options.room` is that room, where a test gives one.
      const room = process.platform === 'win32' ? seen.room : null;
      const width = room ? Math.min(options.width, room.width) : options.width;
      const height = room ? Math.min(options.height, room.height) : options.height;
      this.bounds = { x: options.x ?? 100, y: options.y ?? 100, ...this.swollen(width, height) };
      this.asked = [];
      this.destroyed = false;
      this.minimized = false;
      this.restored = 0;
      this.focused = 0;
      this.webContents = new WebContents(this);
      seen.windows.push(this);
    }
    show() {}
    loadURL(url) {
      seen.loaded.push(url);
    }
    isMinimized() {
      return this.minimized;
    }
    restore() {
      this.restored += 1;
    }
    focus() {
      this.focused += 1;
    }
    getBounds() {
      return { ...this.bounds };
    }
    // At some display scales Windows makes a window a pixel or two larger than it is asked
    // to be: `seen.swell` is by how much, where a test gives one.
    swollen(width, height) {
      const swell = process.platform === 'win32' ? seen.swell : null;
      return { width: width + (swell?.width ?? 0), height: height + (swell?.height ?? 0) };
    }
    setSize(width, height) {
      this.asked.push([width, height]);
      this.bounds = { ...this.bounds, ...this.swollen(width, height) };
    }
    setAlwaysOnTop(flag, level) {
      this.onTop = flag ? level : null;
    }
    isDestroyed() {
      return this.destroyed;
    }
    destroy() {
      this.destroyed = true;
      this.emit('closed');
      // Electron says so at once when the last window has gone.
      if (BrowserWindow.getAllWindows().length === 0) seen.app['window-all-closed']?.();
    }
  }
  class MessageChannelMain {
    constructor() {
      const number = seen.channels.length + 1;
      this.port1 = { end: 1, of: number };
      this.port2 = { end: 2, of: number };
      seen.channels.push(this);
    }
  }
  // The binding: a sender that keeps what it was given, and a send that counts.
  const binding = {
    TextureSender: class {
      constructor(name, width, height) {
        if (bridge === 'refuses' || seen.refused.includes(`${width}x${height}`)) throw new Error('the sender would not start');
        // Spout lists one sender under a name, and gives a second another name; Syphon lets
        // any number share one.
        const taken = process.platform === 'win32' && seen.senders.some((s) => !s.stopped && s.name === name);
        Object.assign(this, { name: taken ? `${name}_1` : name, width, height, stopped: false, preview: null });
        seen.senders.push(this);
      }
      setPreview(width, height, callback) {
        this.preview = { width, height, callback };
      }
      // A sender stops, or throws as it is asked to while `seen.stopThrows` is set.
      stop() {
        if (seen.stopThrows) throw new Error('the sender would not stop');
        this.stopped = true;
      }
    },
    // Sends, or drops the frame for the reason in `seen.defect`.
    sendTextureFromPaintEvent: (sender, info) => {
      if (seen.throwing) throw new Error('the sender broke');
      if (seen.defect) return seen.defect;
      seen.sent.push({ sender, info });
      return undefined;
    },
    getPlatform: () => 'syphon-metal',
  };
  // The forward to the projector: pending until the test settles it.
  const forwarding = {
    forwardSharedTexture: (info, target) => new Promise((resolve) => seen.forwards.push({ info, target, settle: () => resolve(undefined) })),
  };
  const module = {
    app: {
      isPackaged: packaged,
      commandLine: { appendSwitch() {} },
      requestSingleInstanceLock: () => alone,
      relaunch: () => {
        seen.relaunches += 1;
      },
      quit: () => {
        seen.quits += 1;
      },
      on: (name, handler) => {
        seen.app[name] = handler;
      },
      whenReady: () => Promise.resolve(),
      getVersion: () => '1.2.3-rc4',
      // A laptop's two graphics adapters, unless a test gives its own or has the question fail.
      getGPUInfo: () => (options.gpu === 'unknown'
        ? Promise.reject(new Error('the GPU is disabled'))
        : Promise.resolve({ gpuDevice: Array.isArray(options.gpu) ? options.gpu : [{ active: false, vendorId: 0x8086, deviceId: 0xa7a0 }, { active: true, vendorId: 0x10de, deviceId: 0x28e0 }] })),
      getPath: (name) => (name === 'userData' ? seen.userData : path.join(seen.userData, name)),
    },
    BrowserWindow,
    MessageChannelMain,
    ipcMain: {
      handle: (name, handler) => {
        seen.ipc[name] = handler;
      },
      on: (name, handler) => {
        seen.ipc[name] = handler;
      },
    },
    Menu: {
      buildFromTemplate: (template) => template,
      setApplicationMenu: (menu) => {
        seen.menu = menu;
      },
    },
    // The network. A request is sent on to the address in `seen.forward`, or fails where
    // that is null, and is counted in `seen.requests`.
    net: {
      fetch() {},
      request: () => {
        const heard = {};
        return {
          on: (event, hear) => { heard[event] = hear; },
          abort() {},
          end: () => {
            seen.requests += 1;
            if (seen.forward) heard.redirect(302, 'GET', seen.forward);
            else heard.error(new Error('offline'));
          },
        };
      },
    },
    powerSaveBlocker: {
      start: (type) => {
        seen.blockers.push({ type, stopped: false });
        return seen.blockers.length;
      },
      stop: (id) => {
        seen.blockers[id - 1].stopped = true;
      },
    },
    protocol: { registerSchemesAsPrivileged() {}, handle: (scheme) => seen.served.push(scheme) },
    screen: Object.assign(new Emitter(), {
      getAllDisplays: () => seen.displays,
      // The display a window is on: the one holding its top left corner, or the first.
      getDisplayMatching: ({ x, y }) => seen.displays.find(({ bounds: b }) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height) ?? seen.displays[0],
    }),
    session: {
      defaultSession: {
        setPermissionRequestHandler: (handler) => {
          seen.permissions = handler;
        },
        setDisplayMediaRequestHandler: (handler) => {
          seen.displayMedia = handler;
        },
      },
    },
    // A message box, answered with the button in `seen.answer`.
    dialog: {
      showMessageBox: (options) => {
        seen.boxes.push(options);
        return Promise.resolve({ response: seen.answer });
      },
    },
    shell: {
      openExternal: (url) => {
        seen.visited.push(url);
      },
      openPath: (target) => {
        seen.opened.push(target);
        return Promise.resolve('');
      },
    },
  };
  seen.screen = module.screen;
  return { module, seen, binding, forwarding };
}

// The displays the stand-ins can have attached: the computer's own, and a projector beside it.
const BUILT_IN = { id: 1, label: 'Built-in', bounds: { x: 0, y: 0, width: 1728, height: 1117 }, workArea: { x: 0, y: 25, width: 1728, height: 1092 } };
const BESIDE = { id: 2, label: 'Projector', bounds: { x: 1728, y: 0, width: 1920, height: 1080 }, workArea: { x: 1728, y: 0, width: 1920, height: 1080 } };

// The system the tests run on, put back after each test that stood in another.
const HOST = Object.getOwnPropertyDescriptor(process, 'platform');

// Runs the app's main script against the stand-ins, with `argv` on its command line.
// `mode` is written into the mode file first, and `platform` is the system it runs on, held
// until the test ends, since the app reads it again at each switch of mode.
async function start(options = {}, argv = []) {
  const { module, seen, binding, forwarding } = electron(options);
  if (options.mode) writeFileSync(path.join(seen.userData, MODE_FILE), JSON.stringify({ mode: options.mode, size: options.size }));
  vi.resetModules();
  vi.doMock('electron', () => module);
  vi.doMock('@napolab/texture-bridge-core', () => {
    seen.bridgeLoaded = true;
    if (options.bridge === 'throws') throw new Error('the binding is missing');
    return binding;
  });
  vi.doMock('@napolab/texture-bridge-core/electron', () => forwarding);
  // Windows' choice of graphics adapter for the app: read from `seen.preference`, and a
  // write is kept in `seen.preferences` unless the test has Windows refuse it.
  vi.doMock('../desktop/adapter.js', () => ({
    PREFERENCES: [0, 1, 2],
    readPreference: async () => ({ data: '', preference: seen.preference }),
    writePreference: async (exe, preference) => {
      if (options.preference === 'refused') return false;
      seen.preferences.push([exe, preference]);
      return true;
    },
  }));
  const before = process.argv;
  process.argv = [...before, ...argv];
  if (options.platform) Object.defineProperty(process, 'platform', { ...HOST, value: options.platform });
  try {
    await import('../desktop/main.js');
    // What the app does once Electron is ready, which in output mode waits on the binding.
    await until(() => seen.loaded.length > 0 || seen.quits > 0, 1000);
  } finally {
    process.argv = before;
  }
  return seen;
}

afterEach(() => {
  Object.defineProperty(process, 'platform', HOST);
  vi.doUnmock('electron');
  vi.doUnmock('@napolab/texture-bridge-core');
  vi.doUnmock('@napolab/texture-bridge-core/electron');
  vi.useRealTimers();
});

const PAGE = 'app://pulsr/';
// An IPC event from one of the app's windows, as Electron hands it to a handler.
const from = (window, url) => ({ sender: window.webContents, senderFrame: { url } });
// What a window's page was sent on one channel, in order.
const sentOn = (window, channel) => window.webContents.sent.filter(([name]) => name === channel).map(([, message]) => message);

test('a packaged app shows its own page whatever --dev says, and the dev server only outside one', async () => {
  const packaged = await start({ packaged: true }, ['--dev']);
  expect(packaged.loaded).toEqual([PAGE]);
  expect(packaged.served).toEqual(['app']);
  const working = await start({ packaged: false }, ['--dev']);
  expect(working.loaded).toEqual(['http://localhost:8137/']);
  expect(working.served).toEqual([]);
  expect((await start({ packaged: false })).loaded).toEqual([PAGE]);
});

test('a second start of the app gives way to the first, which comes to the front', async () => {
  const second = await start({ alone: false });
  expect(second.quits).toBe(1);
  expect(second.windows).toEqual([]);
  expect(second.ipc).toEqual({});

  const first = await start({ alone: true });
  expect(first.quits).toBe(0);
  const [window] = first.windows;
  window.minimized = true;
  first.app['second-instance']();
  expect(window.restored).toBe(1);
  expect(window.focused).toBe(1);
  // With its window closed, as a Mac keeps an app open without one, it opens another.
  first.windows.length = 0;
  first.app['second-instance']();
  expect(first.windows.length).toBe(1);
});

test('the page may open sound inputs, the computer\'s sound and MIDI and keep the screen awake, but not a camera', async () => {
  const seen = await start();
  const allowed = (permission, details) => new Promise((resolve) => seen.permissions(null, permission, resolve, details));
  expect(await allowed('media', { requestingUrl: PAGE, mediaTypes: ['audio'] })).toBe(true);
  expect(await allowed('media', { requestingUrl: PAGE, mediaTypes: ['audio', 'video'] })).toBe(false);
  expect(await allowed('media', { requestingUrl: PAGE, mediaTypes: ['video'] })).toBe(false);
  expect(await allowed('display-capture', { requestingUrl: PAGE, mediaTypes: ['video', 'audio'] })).toBe(true);
  for (const permission of ['midi', 'midiSysex', 'screen-wake-lock', 'fullscreen', 'clipboard-sanitized-write']) {
    expect(await allowed(permission, { requestingUrl: PAGE }), permission).toBe(true);
  }
  expect(await allowed('geolocation', { requestingUrl: PAGE })).toBe(false);
  expect(await allowed('media', { requestingUrl: 'https://example.com/', mediaTypes: ['audio'] })).toBe(false);

  // A share asked for by the page gets the computer's sound; one from anywhere else, nothing.
  const shared = (request) => new Promise((resolve) => seen.displayMedia(request, resolve));
  const frame = { url: PAGE };
  expect(await shared({ frame })).toEqual({ video: frame, audio: 'loopback' });
  expect(await shared({ frame: { url: 'https://example.com/' } })).toBe(null);
  expect(await shared({ frame: null })).toBe(null);
});

// An OSC message with no arguments: its address and an empty list of type tags, each
// padded with zeros to a multiple of four bytes.
const padded = (text) => {
  const bytes = [...new TextEncoder().encode(text), 0];
  while (bytes.length % 4) bytes.push(0);
  return bytes;
};
const send = (port, address) => new Promise((resolve) => {
  const socket = dgram.createSocket('udp4');
  socket.send(new Uint8Array([...padded(address), ...padded(',')]), port, '127.0.0.1', () => {
    socket.close();
    resolve();
  });
});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A port the system picks: one that nothing holds and a program may open. A port picked
// by number can be one the system keeps back, as Windows does with whole ranges of them.
const freePort = () => new Promise((resolve) => {
  const socket = dgram.createSocket('udp4');
  socket.bind(0, '127.0.0.1', () => {
    const { port } = socket.address();
    socket.close(() => resolve(port));
  });
});
async function until(done, most = 2000) {
  for (let waited = 0; !done() && waited < most; waited += 10) await new Promise((resolve) => setTimeout(resolve, 10));
}

test('osc: a stop while the port opens leaves nothing listening, the newest request wins, and only the page may ask', async () => {
  const { ipc } = await start({}, ['--osc-local']);
  const got = [];
  const window = { isDestroyed: () => false, send: (channel, message) => got.push(message) };
  const page = { senderFrame: { url: PAGE }, sender: window };
  const stranger = { senderFrame: { url: 'https://example.com/' }, sender: window };
  const port = await freePort();
  let other = await freePort();
  while (other === port) other = await freePort();
  expect(await ipc['osc:listen'](stranger, port)).toEqual({ ok: false, why: 'not allowed' });

  // Switched on, then off again before the port has opened.
  const opening = ipc['osc:listen'](page, port);
  expect(await ipc['osc:close'](page)).toEqual({ ok: true });
  expect((await opening).ok).toBe(false);
  await send(port, '/pulsr/roll');
  await pause(100);
  expect(got).toEqual([]);
  // Nothing holds the port.
  const free = await listenOsc(port, () => {}, '127.0.0.1');
  // Compared whole, so that a port that cannot be had says why.
  expect({ ok: free.ok, why: free.why }).toEqual({ ok: true, why: undefined });
  free.close();

  // Of two requests in flight, the later one is the one that stays open.
  const one = ipc['osc:listen'](page, port);
  const two = ipc['osc:listen'](page, other);
  expect((await one).ok).toBe(false);
  expect(await two).toEqual({ ok: true, port: other });
  await send(port, '/pulsr/back');
  await send(other, '/pulsr/roll');
  await until(() => got.length > 0);
  await pause(50);
  expect(got).toEqual([{ address: '/pulsr/roll', args: [] }]);

  // Only the page may stop it.
  expect(await ipc['osc:close'](stranger)).toEqual({ ok: false, why: 'not allowed' });
  await send(other, '/pulsr/roll');
  await until(() => got.length > 1);
  expect(got.length).toBe(2);
  expect(await ipc['osc:close'](page)).toEqual({ ok: true });
});

test('osc: a port another program holds is reported, not shared', async () => {
  const port = await freePort();
  // Another program on the port, one that would let others share it.
  const other = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  await new Promise((resolve) => other.bind(port, '127.0.0.1', resolve));
  try {
    expect(await listenOsc(port, () => {}, '127.0.0.1')).toEqual({ ok: false, why: 'the port is in use' });
  } finally {
    other.close();
  }
  // Once it has gone the port can be had, and had again straight after letting it go.
  for (let i = 0; i < 3; i++) {
    const heard = await listenOsc(port, () => {}, '127.0.0.1');
    expect(heard.ok).toBe(true);
    heard.close();
  }
});

test('the mode file reads back what was written, and anything broken reads as single', () => {
  const plain = { mode: 'single', size: '1920x1080', desk: null };
  const dir = mkdtempSync(path.join(tmpdir(), 'pulsr-mode-'));
  const file = path.join(dir, MODE_FILE);
  expect(readMode(path.join(dir, 'missing'))).toEqual(plain);
  writeFileSync(file, '{');
  expect(readMode(dir)).toEqual(plain);
  for (const text of ['null', '[]', '"output"', JSON.stringify({ mode: 'party', size: 1920, desk: { x: 'left' } })]) {
    writeFileSync(file, text);
    expect(readMode(dir), text).toEqual(plain);
  }
  writeFileSync(file, JSON.stringify({ mode: 'output', size: '7x7' }));
  expect(readMode(dir)).toEqual({ ...plain, mode: 'output' });

  const desk = { x: 10, y: 20, width: 1440, height: 900 };
  writeMode(dir, { size: '3840x2160', desk });
  expect(readMode(dir)).toEqual({ mode: 'output', size: '3840x2160', desk });
  // A change keeps what it does not name.
  writeMode(dir, { mode: 'single' });
  expect(readMode(dir)).toEqual({ mode: 'single', size: '3840x2160', desk });
  // A folder that cannot be written to is no reason to stop.
  expect(() => writeMode(path.join(file, 'inside a file'), { mode: 'output' })).not.toThrow();
});

test('output mode is offered on the Mac and on Windows', () => {
  expect(['darwin', 'win32', 'linux'].map(offered)).toEqual([true, true, false]);
});

test('the output sizes are the five listed, 1920x1080 first chosen', () => {
  expect(OUTPUT_SIZES.map((s) => s.name)).toEqual(['1280x720', '1920x1080', '2560x1440', '3840x2160', '1080x1920']);
  expect(OUTPUT_SIZES[4]).toEqual({ name: '1080x1920', width: 1080, height: 1920 });
  expect(DEFAULT_SIZE.name).toBe('1920x1080');
  expect(sizeOf('nonsense').name).toBe('1920x1080');
  expect(sizeOf(undefined).name).toBe('1920x1080');
  expect(sizeOf('2560x1440')).toEqual({ name: '2560x1440', width: 2560, height: 1440 });
});

test('single mode never loads the binding', async () => {
  const seen = await start({ mode: 'single' });
  expect(seen.bridgeLoaded).toBe(false);
  expect(seen.loaded).toEqual([PAGE]);
  const [window] = seen.windows;
  expect(window.options.webPreferences.offscreen).toBeUndefined();
  expect([window.options.width, window.options.height]).toEqual([1280, 800]);
  // On the Mac and on Windows the View menu offers output mode; elsewhere the menu is as it was.
  const view = (menu) => menu.find((item) => item.label === 'View').submenu.map((item) => item.role ?? item.label ?? item.type);
  const top = (menu) => menu.map((item) => item.role ?? item.label);
  const mac = await start({ mode: 'single', platform: 'darwin' });
  expect(view(mac.menu)).toEqual(['togglefullscreen', 'reload', 'toggleDevTools', 'separator', 'Output mode']);
  expect(top(mac.menu)).toEqual(['appMenu', 'editMenu', 'View', 'windowMenu', 'help']);
  const outputItem = (menu) => menu.find((item) => item.label === 'View').submenu.find((item) => item.label === 'Output mode');
  expect(outputItem(mac.menu).accelerator).toBe('CmdOrCtrl+Shift+O');
  expect(mac.bridgeLoaded).toBe(false);
  // Windows has no app menu to quit from, and closing the desk does not quit, so its menu
  // has a way out of its own.
  const windows = await start({ mode: 'single', platform: 'win32' });
  expect(view(windows.menu)).toEqual(['togglefullscreen', 'reload', 'toggleDevTools', 'separator', 'Output mode']);
  expect(top(windows.menu)).toEqual(['fileMenu', 'editMenu', 'View', 'windowMenu', 'help']);
  expect(outputItem(windows.menu).accelerator).toBe('CmdOrCtrl+Shift+O');
  expect(windows.bridgeLoaded).toBe(false);
  const linux = await start({ mode: 'single', platform: 'linux' });
  expect(view(linux.menu)).toEqual(['togglefullscreen', 'reload', 'toggleDevTools']);
  expect(top(linux.menu)).toEqual(['editMenu', 'View', 'windowMenu', 'help']);
});

test('output mode opens a hidden output page and the desk, both answering as pulsr', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  expect(seen.bridgeLoaded).toBe(true);
  expect(seen.loaded).toEqual([`${PAGE}?output`, `${PAGE}desk.html`]);
  const [output, desk] = seen.windows;
  expect(output.options.webPreferences.offscreen).toEqual({ useSharedTexture: true, deviceScaleFactor: 1 });
  expect(output.options.webPreferences.backgroundThrottling).toBe(false);
  expect(output.options.show).toBe(false);
  // With a frame, or a frameless window's border for resizing, Windows makes the window a
  // little larger than asked at a display scale over 100%, and its frames with it.
  expect(output.options).toMatchObject({ frame: false, thickFrame: false });
  expect([output.options.width, output.options.height]).toEqual([1920, 1080]);
  expect(output.webContents.frameRate).toBe(60);
  expect([desk.options.width, desk.options.height]).toEqual([1440, 900]);
  expect(seen.senders.map((s) => [s.name, s.width, s.height])).toEqual([['pulsr', 1920, 1080]]);
  expect([seen.senders[0].preview.width, seen.senders[0].preview.height]).toEqual([960, 540]);

  // The permission check passes the query string and the desk's own page, and nothing else.
  const allowed = (permission, details) => new Promise((resolve) => seen.permissions(null, permission, resolve, details));
  expect(await allowed('media', { requestingUrl: `${PAGE}?output&sound=system#preset=moon`, mediaTypes: ['audio'] })).toBe(true);
  expect(await allowed('display-capture', { requestingUrl: `${PAGE}?output`, mediaTypes: ['video', 'audio'] })).toBe(true);
  expect(await allowed('midi', { requestingUrl: `${PAGE}desk.html` })).toBe(true);
  expect(await allowed('midi', { requestingUrl: `${PAGE}projector.html` })).toBe(true);
  expect(await allowed('midi', { requestingUrl: `${PAGE}somewhere.html` })).toBe(false);

  // Once both pages have loaded each gets one end of a channel, and again after a reload.
  output.webContents.emit('did-finish-load');
  expect(seen.channels.length).toBe(0);
  desk.webContents.emit('did-finish-load');
  expect(seen.channels.length).toBe(1);
  expect(output.webContents.posted).toEqual([['link', [seen.channels[0].port1]]]);
  expect(desk.webContents.posted).toEqual([['link', [seen.channels[0].port2]]]);
  desk.webContents.emit('did-finish-load');
  expect(seen.channels.length).toBe(2);
  expect(output.webContents.posted[1]).toEqual(['link', [seen.channels[1].port1]]);
  expect(desk.webContents.posted[1]).toEqual(['link', [seen.channels[1].port2]]);

  // Each paint at the output's size goes to the sender; the preview the sender makes goes to the desk.
  const release = vi.fn();
  output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release } });
  expect(seen.sent.length).toBe(1);
  expect(release).toHaveBeenCalledOnce();
  const data = new Uint8Array(960 * 540 * 4);
  seen.senders[0].preview.callback({ width: 960, height: 540, data });
  expect(sentOn(desk, 'preview')).toEqual([{ width: 960, height: 540, data }]);
});

test('reopening in output mode where it cannot start opens the single window and says why', async () => {
  const cases = [
    { platform: 'linux' },
    { platform: 'darwin', bridge: 'throws' },
    { platform: 'darwin', bridge: 'refuses' },
    { platform: 'win32', bridge: 'throws' },
    { platform: 'win32', bridge: 'refuses' },
  ];
  for (const options of cases) {
    const seen = await start({ mode: 'output', ...options });
    const label = JSON.stringify(options);
    expect(seen.loaded, label).toEqual([PAGE]);
    expect(seen.windows.length, label).toBe(1);
    expect(readMode(seen.userData).mode, label).toBe('single');
    expect(seen.bridgeLoaded, label).toBe(options.platform !== 'linux');
    // The page is told why once it has loaded.
    const [window] = seen.windows;
    expect(sentOn(window, 'notice'), label).toEqual([]);
    window.webContents.emit('did-finish-load');
    const [notice] = sentOn(window, 'notice');
    // The sender is named as the system has it.
    expect(notice, label).toMatch({ linux: /not offered/, darwin: /Syphon/, win32: /Spout/ }[options.platform]);
    expect(notice, label).not.toMatch({ linux: /Syphon|Spout/, darwin: /Spout/, win32: /Syphon/ }[options.platform]);
  }
});

test('a paint after stop or with the old size is released and goes nowhere', () => {
  const calls = [];
  const sinks = { stopped: false, size: { width: 1920, height: 1080 }, sender: { send: () => calls.push('send') }, projector: null, preview: null, onFrame: () => calls.push('frame') };
  const paint = (w, h) => ({ texture: { textureInfo: { codedSize: { width: w, height: h } }, release: () => calls.push('release') } });
  paintStep(sinks, paint(1920, 1080));
  paintStep(sinks, paint(1280, 720));
  sinks.stopped = true;
  expect(() => paintStep(sinks, paint(1920, 1080))).not.toThrow();
  expect(calls).toEqual(['send', 'frame', 'release', 'release', 'release']);
  // A paint with no texture has nothing to release.
  expect(() => paintStep(sinks, {})).not.toThrow();
});

test('a paint that cannot be used is told of, with why', () => {
  const skips = [];
  const sinks = { stopped: false, size: { width: 1920, height: 1080 }, sender: { send() {} }, onSkip: (why) => skips.push(why) };
  const paint = (w, h) => ({ texture: { textureInfo: { codedSize: { width: w, height: h } }, release() {} } });
  paintStep(sinks, paint(1920, 1080));
  paintStep(sinks, paint(1294, 727));
  paintStep(sinks, {});
  expect(skips).toEqual(['at 1294×727', 'with no texture']);
  // One at another size comes with that size.
  const sizes = [];
  paintStep({ ...sinks, onSkip: (_why, size) => sizes.push(size) }, paint(1921, 1081));
  expect(sizes).toEqual([{ width: 1921, height: 1081 }]);
  // Telling of it never breaks the paint, and nothing is told once output is stopping.
  sinks.onSkip = () => {
    throw new Error('nobody listening');
  };
  expect(() => paintStep(sinks, paint(1280, 720))).not.toThrow();
  sinks.stopped = true;
  sinks.onSkip = (why) => skips.push(why);
  paintStep(sinks, {});
  expect(skips).toHaveLength(2);
});

test('a sink that throws is reported once and the texture is still released', () => {
  const calls = [];
  const reports = [];
  const sinks = {
    stopped: false,
    size: { width: 1920, height: 1080 },
    projector: () => {
      calls.push('forward');
      throw new Error('the projector is gone');
    },
    sender: { send: () => calls.push('send') },
    preview: () => calls.push('preview'),
    onFrame: () => calls.push('frame'),
    report: (sink, error) => reports.push([sink, error.message]),
  };
  const paint = () => ({ texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release: () => calls.push('release') } });
  paintStep(sinks, paint());
  paintStep(sinks, paint());
  expect(calls).toEqual(['forward', 'send', 'preview', 'frame', 'release', 'forward', 'send', 'preview', 'frame', 'release']);
  expect(reports).toEqual([['projector', 'the projector is gone']]);
  // Even a throw in the release itself goes no further.
  sinks.sender = { send: () => { throw new Error('sender stopped'); } };
  const broken = { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release: () => { throw new Error('released twice'); } } };
  expect(() => paintStep(sinks, broken)).not.toThrow();
  expect(reports).toEqual([['projector', 'the projector is gone'], ['sender', 'sender stopped'], ['release', 'released twice']]);
});

test('the desk\'s drag reaches the hidden page at output pixels, with the wheel turned round', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  const drag = (event, window = desk, url = `${PAGE}desk.html`) => seen.ipc['output:drag'](from(window, url), event);
  drag({ type: 'move', x: 0.5, y: 0.5 });
  drag({ type: 'down', x: 0.5, y: 0.25, button: 0 });
  drag({ type: 'move', x: 0.75, y: 0.25 });
  drag({ type: 'up', x: 0.75, y: 0.25, button: 0 });
  drag({ type: 'down', x: 0.1, y: 0.1, button: 2 });
  drag({ type: 'move', x: 0.2, y: 0.1 });
  drag({ type: 'up', x: 0.2, y: 0.1, button: 2 });
  drag({ type: 'wheel', x: 0.5, y: 0.5, deltaX: 10, deltaY: 120 });
  // Nonsense, and anything not from the desk, is dropped.
  drag({ type: 'move', x: 'middle', y: 0.5 });
  drag({ type: 'jump', x: 0.5, y: 0.5 });
  drag({ type: 'down', x: 0.5, y: 0.5, button: 0 }, output, `${PAGE}?output`);
  expect(output.webContents.inputs).toEqual([
    { type: 'mouseMove', x: 960, y: 540, modifiers: [] },
    { type: 'mouseDown', x: 960, y: 270, button: 'left', clickCount: 1 },
    { type: 'mouseMove', x: 1440, y: 270, modifiers: ['leftButtonDown'] },
    { type: 'mouseUp', x: 1440, y: 270, button: 'left', clickCount: 1 },
    { type: 'mouseDown', x: 192, y: 108, button: 'right', clickCount: 1 },
    { type: 'mouseMove', x: 384, y: 108, modifiers: ['rightButtonDown'] },
    { type: 'mouseUp', x: 384, y: 108, button: 'right', clickCount: 1 },
    { type: 'mouseWheel', x: 960, y: 540, deltaX: -10, deltaY: -120, canScroll: true },
  ]);

  // A new size: a new sender, the window resized, the pages told, and the size kept.
  expect(await seen.ipc['output:set'](from(desk, `${PAGE}desk.html`), { size: '1280x720' })).toEqual({ ok: true });
  expect(seen.senders.map((s) => [s.width, s.height, s.stopped])).toEqual([[1920, 1080, true], [1280, 720, false]]);
  expect([output.getBounds().width, output.getBounds().height]).toEqual([1280, 720]);
  expect(sentOn(output, 'facts').at(-1).size).toEqual({ name: '1280x720', width: 1280, height: 720 });
  expect(sentOn(desk, 'facts').at(-1)).toMatchObject({ name: 'pulsr', projector: null, failure: null });
  // The desk is told which graphics adapter the app draws on.
  expect(sentOn(desk, 'facts').at(-1).graphics).toBe('Intel a7a0, NVIDIA 28e0 (in use)');
  expect(readMode(seen.userData).size).toBe('1280x720');
  // A paint still at the old size is let go, unsent.
  output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  expect(seen.sent.length).toBe(0);
  drag({ type: 'down', x: 0.5, y: 0.5, button: 0 });
  expect(output.webContents.inputs.at(-1)).toMatchObject({ x: 640, y: 360 });
});

test('closing the desk closes the app in output mode, which opens again on the look and sound it had', async () => {
  for (const platform of ['darwin', 'win32']) {
    const seen = await start({ mode: 'output', platform });
    const [output, desk] = seen.windows;
    seen.ipc['output:look']({ sender: output.webContents, senderFrame: { url: `${PAGE}?output` } }, { fragment: 'preset=sea&palette=solarized', sound: { route: 'system' } });
    const closing = { prevented: false, preventDefault() { this.prevented = true; } };
    desk.emit('close', closing);
    // The close goes ahead, the output page is asked nothing, and the mode is kept.
    expect([closing.prevented, seen.quits], platform).toEqual([false, 1]);
    expect(sentOn(output, 'mode:ask')).toEqual([]);
    expect(readMode(seen.userData)).toMatchObject({ mode: 'output', desk: desk.getBounds() });
    const again = await start({ platform, userData: seen.userData });
    expect(again.loaded, platform).toEqual([`${PAGE}?output&sound=system#preset=sea&palette=solarized`, `${PAGE}desk.html`]);
    // What was kept is used once.
    const later = await start({ platform, userData: seen.userData });
    expect(later.loaded[0]).toBe(`${PAGE}?output`);
  }
});

test('the desk\'s way back asks the output page for its look and opens the single window with it', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  seen.ipc['mode:switch'](from(desk, `${PAGE}desk.html`), { mode: 'single' });
  expect(sentOn(output, 'mode:ask')).toEqual([{ mode: 'single' }]);
  expect(desk.destroyed).toBe(false);

  await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: 'preset=moon', sound: { route: 'system' } });
  // The single window opens past its cover, on the sound that was playing.
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing&sound=system#preset=moon`);
  // The test signal is carried there too, though not into output mode.
  const tested = await start({ mode: 'output', platform: 'darwin' });
  await tested.ipc['mode:switch'](from(tested.windows[0], `${PAGE}?output`), { mode: 'single', fragment: '', sound: { route: 'test' } });
  expect(tested.loaded.at(-1)).toBe(`${PAGE}?playing&sound=test`);
  expect([output.destroyed, desk.destroyed]).toEqual([true, true]);
  expect(seen.senders[0].stopped).toBe(true);
  expect(readMode(seen.userData)).toMatchObject({ mode: 'single', desk: desk.getBounds() });

  // And back: the single window's answer opens output mode with its look and its sound.
  const single = seen.windows.at(-1);
  await seen.ipc['mode:switch'](from(single, `${PAGE}#preset=moon`), { mode: 'output', fragment: 'preset=hallway', sound: { route: 'mic', input: 'line 2' } });
  expect(seen.loaded.slice(-2)).toEqual([`${PAGE}?output&sound=mic&input=line%202#preset=hallway`, `${PAGE}desk.html`]);
  expect(single.destroyed).toBe(true);
  expect(readMode(seen.userData).mode).toBe('output');
  // The desk opens where it was left.
  expect(seen.windows.at(-1).options).toMatchObject(desk.getBounds());
  // The computer's own sound goes as `sound=system`.
  const again = seen.windows.at(-2);
  seen.ipc['mode:switch'](from(seen.windows.at(-1), `${PAGE}desk.html`), { mode: 'single' });
  await seen.ipc['mode:switch'](from(again, `${PAGE}?output`), { mode: 'single', fragment: '', sound: null });
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing`);
  await seen.ipc['mode:switch'](from(seen.windows.at(-1), PAGE), { mode: 'output', fragment: 'preset=sea', sound: { route: 'system' } });
  expect(seen.loaded.at(-2)).toBe(`${PAGE}?output&sound=system#preset=sea`);
});

test('on Windows, output mode opens as on the Mac, and going back to the single window does not quit the app', async () => {
  const seen = await start({ mode: 'output', platform: 'win32' });
  expect(seen.loaded).toEqual([`${PAGE}?output`, `${PAGE}desk.html`]);
  const [output, desk] = seen.windows;
  expect(seen.senders.map((s) => [s.name, s.width, s.height])).toEqual([['pulsr', 1920, 1080]]);
  // Between the desk closing and the single window opening no window is open, which
  // Electron reports; anywhere but on a Mac that would otherwise be taken as the end.
  seen.ipc['mode:switch'](from(desk, `${PAGE}desk.html`), { mode: 'single' });
  await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: 'preset=moon', sound: null });
  expect([output.destroyed, desk.destroyed]).toEqual([true, true]);
  expect(seen.quits).toBe(0);
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing#preset=moon`);
  expect(readMode(seen.userData).mode).toBe('single');
  // The single window closed in its turn is the end of the app.
  seen.windows.at(-1).destroy();
  expect(seen.quits).toBe(1);
});

test('a desk that goes without asking still takes the app back to the single window', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  desk.destroy();
  expect(sentOn(output, 'mode:ask')).toEqual([{ mode: 'single' }]);
  await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: 'preset=moon', sound: null });
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing#preset=moon`);
  expect(output.destroyed).toBe(true);
});

test('a page that does not answer in time is switched anyway, with no fragment', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  seen.ipc['mode:switch'](from(desk, `${PAGE}desk.html`), { mode: 'single' });
  expect(sentOn(output, 'mode:ask')).toEqual([{ mode: 'single' }]);
  vi.advanceTimersByTime(1999);
  expect(output.destroyed).toBe(false);
  vi.advanceTimersByTime(1);
  vi.useRealTimers();
  await until(() => output.destroyed);
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing`);
  // An answer that comes too late changes nothing.
  await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: 'preset=moon', sound: null });
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing`);
});

test('osc in output mode reaches the output page, not the desk', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' }, ['--osc-local']);
  const [output, desk] = seen.windows;
  const port = await freePort();
  expect(await seen.ipc['osc:listen'](from(desk, `${PAGE}desk.html`), port)).toEqual({ ok: false, why: 'not allowed' });
  expect(await seen.ipc['osc:listen'](from(output, `${PAGE}?output&sound=system`), port)).toEqual({ ok: true, port });
  await send(port, '/pulsr/roll');
  await until(() => sentOn(output, 'osc').length > 0);
  expect(sentOn(output, 'osc')).toEqual([{ address: '/pulsr/roll', args: [] }]);
  expect(sentOn(desk, 'osc')).toEqual([]);
  expect(await seen.ipc['osc:close'](from(output, `${PAGE}?output`))).toEqual({ ok: true });
});

test('a second start of the app in output mode brings the desk to the front', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  seen.app['second-instance']();
  expect([output.focused, desk.focused]).toEqual([0, 1]);
});

test('the desk hears when the picture stops going out, and again when it resumes', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  const failure = () => sentOn(desk, 'facts').at(-1)?.failure;
  const paint = () => output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  output.webContents.emit('did-finish-load');
  // Frames at 60 a second: no failure, and the rate measured.
  for (let i = 0; i < 70; i++) {
    paint();
    vi.advanceTimersByTime(1000 / 60);
  }
  vi.advanceTimersByTime(1000);
  expect(sentOn(desk, 'facts').some((facts) => facts.fps >= 59 && facts.fps <= 61)).toBe(true);
  expect(failure()).toBe(null);
  // No frame for over a second is a stall.
  vi.advanceTimersByTime(2000);
  expect(failure()?.kind).toBe('stalled');
  // A frame that goes out ends it.
  paint();
  expect(failure()).toBe(null);
  // Frames that arrive but are all dropped are said to be, with the binding's reason.
  seen.defect = { reason: 'no-io-surface' };
  for (let i = 0; i < 150; i++) {
    paint();
    vi.advanceTimersByTime(1000 / 60);
  }
  expect(failure()).toEqual({ kind: 'dropping', detail: 'no-io-surface' });
  seen.defect = null;
  paint();
  expect(failure()).toBe(null);
  // A crashed page lasts until it is made again.
  output.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  expect(failure()).toEqual({ kind: 'crashed', detail: 'crashed' });
  vi.advanceTimersByTime(3000);
  expect(failure()).toEqual({ kind: 'crashed', detail: 'crashed' });
});

test('a restart makes the hidden page again on its own page, and links it to the desk', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  output.webContents.emit('did-finish-load');
  desk.webContents.emit('did-finish-load');
  expect(await seen.ipc['output:restart'](from(output, `${PAGE}?output`))).toEqual({ ok: false, why: 'not allowed' });
  expect(await seen.ipc['output:restart'](from(desk, `${PAGE}desk.html`))).toEqual({ ok: true });
  expect([output.destroyed, seen.senders[0].stopped, desk.destroyed]).toEqual([true, true, false]);
  const again = seen.windows.at(-1);
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?output`);
  expect(seen.channels.length).toBe(1);
  again.webContents.emit('did-finish-load');
  expect(seen.channels.length).toBe(2);
  expect(again.webContents.posted).toEqual([['link', [seen.channels[1].port1]]]);
  expect(desk.webContents.posted.at(-1)).toEqual(['link', [seen.channels[1].port2]]);
  // The old page's late paint goes nowhere.
  output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  expect(seen.sent.length).toBe(0);
});

test('a restart after a crash opens the output on the look and sound it last kept, not the first', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  const fromOutput = from(output, `${PAGE}?output`);
  const fromDesk = from(desk, `${PAGE}desk.html`);
  seen.ipc['output:look'](fromOutput, { fragment: 'preset=moon', sound: { route: 'mic', input: 'line 2' } });
  seen.ipc['output:look'](fromOutput, { fragment: 'preset=sea&view=1.00,2.00,3.00,0.00,0.00,0.00', sound: { route: 'test' } });
  // Only the hidden page is heard, and only with a look it could have written.
  seen.ipc['output:look'](fromDesk, { fragment: 'preset=vapor', sound: null });
  seen.ipc['output:look'](fromOutput, { fragment: 'x'.repeat(70000), sound: null });
  seen.ipc['output:look'](fromOutput, { fragment: 42, sound: null });
  seen.ipc['output:look'](fromOutput, null);
  output.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  expect(await seen.ipc['output:restart'](fromDesk)).toEqual({ ok: true });
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?output&sound=test#preset=sea&view=1.00,2.00,3.00,0.00,0.00,0.00`);

  // The page that has gone is not heard; the new one is. Files are not carried: they have
  // to be picked again.
  const again = seen.windows.at(-1);
  seen.ipc['output:look'](fromOutput, { fragment: 'preset=vapor', sound: null });
  seen.ipc['output:look'](from(again, `${PAGE}?output`), { fragment: 'preset=hills', sound: { route: 'files' } });
  await seen.ipc['output:restart'](fromDesk);
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?output#preset=hills`);
});

test('a restart with nothing kept yet opens the output on the look and sound the mode started with', async () => {
  const seen = await start({ platform: 'darwin' });
  const single = seen.windows[0];
  await seen.ipc['mode:switch'](from(single, PAGE), { mode: 'output', fragment: 'preset=hallway', sound: { route: 'mic', input: 'line 2' } });
  const desk = seen.windows.at(-1);
  expect(await seen.ipc['output:restart'](from(desk, `${PAGE}desk.html`))).toEqual({ ok: true });
  expect(seen.loaded.at(-1)).toBe(`${PAGE}?output&sound=mic&input=line%202#preset=hallway`);
  // The test signal is no sound to carry across a switch of mode, only across a restart.
  seen.ipc['mode:switch'](from(desk, `${PAGE}desk.html`), { mode: 'single' });
  const output = seen.windows.at(-1);
  await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: '', sound: null });
  await seen.ipc['mode:switch'](from(seen.windows.at(-1), PAGE), { mode: 'output', fragment: 'preset=sea', sound: { route: 'test' } });
  expect(seen.loaded.at(-2)).toBe(`${PAGE}?output#preset=sea`);
});

test('a sink that fails again after working again is reported again', () => {
  const reports = [];
  let broken = true;
  const sinks = {
    stopped: false,
    size: { width: 1920, height: 1080 },
    sender: { send: () => { if (broken) throw new Error('the sender broke'); } },
    report: (sink) => reports.push(sink),
  };
  const paint = () => ({ texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  paintStep(sinks, paint());
  paintStep(sinks, paint());
  expect(reports).toEqual(['sender']);
  broken = false;
  paintStep(sinks, paint());
  broken = true;
  paintStep(sinks, paint());
  paintStep(sinks, paint());
  expect(reports).toEqual(['sender', 'sender']);
});

test('a sender that throws again after recovering is reported again, and its frames are not counted', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  const failure = () => sentOn(desk, 'facts').at(-1)?.failure;
  const paint = () => output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  output.webContents.emit('did-finish-load');
  seen.throwing = true;
  paint();
  expect(failure()).toEqual({ kind: 'sender', detail: 'the sender broke' });
  seen.throwing = false;
  paint();
  expect(failure()).toBe(null);
  seen.throwing = true;
  // Long enough for a whole measured second of throws to reach the desk.
  for (let i = 0; i < 200; i++) {
    paint();
    vi.advanceTimersByTime(1000 / 60);
  }
  expect(failure()).toEqual({ kind: 'sender', detail: 'the sender broke' });
  expect(sentOn(desk, 'facts').at(-1).fps).toBe(0);
});

test('a size the sender refuses is not kept, and the desk is told', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin', refused: ['3840x2160'] });
  const [output, desk] = seen.windows;
  const answer = await seen.ipc['output:set'](from(desk, `${PAGE}desk.html`), { size: '3840x2160' });
  expect(answer).toEqual({ ok: false, why: expect.stringMatching(/3840x2160/) });
  expect(sentOn(desk, 'notice').at(-1)).toMatch(/3840x2160/);
  expect(sentOn(desk, 'facts').at(-1).size.name).toBe('1920x1080');
  expect(readMode(seen.userData).size).toBe('1920x1080');
  expect([output.getBounds().width, seen.senders.at(-1).width, seen.senders.at(-1).stopped]).toEqual([1920, 1920, false]);
  // A restart uses the size that worked.
  await seen.ipc['output:restart'](from(desk, `${PAGE}desk.html`));
  expect(seen.windows.at(-1).options.width).toBe(1920);
});

test('on Windows the hidden window is the output size even where the screen has less room', async () => {
  // A 1920x1080 screen with a taskbar: the window is made 1040 high, and has to be set.
  const seen = await start({ mode: 'output', platform: 'win32', room: { width: 1920, height: 1040 } });
  const [output, desk] = seen.windows;
  expect([output.options.height, output.getBounds().width, output.getBounds().height]).toEqual([1080, 1920, 1080]);
  output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  expect(seen.sent.length).toBe(1);
  // The desk is an ordinary window, and is left as it was made.
  expect(desk.getBounds().height).toBeLessThanOrEqual(1040);
  // A restart makes the window again, and it is set again.
  await seen.ipc['output:restart'](from(desk, `${PAGE}desk.html`));
  expect([seen.windows.at(-1).getBounds().width, seen.windows.at(-1).getBounds().height]).toEqual([1920, 1080]);
});

test('a hidden window that comes out larger than asked is asked for that much less', async () => {
  const seen = await start({ mode: 'output', platform: 'win32', swell: { width: 1, height: 2 } });
  const [output, desk] = seen.windows;
  expect(output.asked.at(-1)).toEqual([1919, 1078]);
  expect([output.getBounds().width, output.getBounds().height]).toEqual([1920, 1080]);
  // A change of size is corrected in the same way.
  expect(await seen.ipc['output:set'](from(desk, `${PAGE}desk.html`), { size: '1280x720' })).toEqual({ ok: true });
  expect([output.getBounds().width, output.getBounds().height]).toEqual([1280, 720]);
});

test('paints a little off the output size correct the window, a few times and not at once', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  try {
    const seen = await start({ mode: 'output', platform: 'win32' });
    const [output] = seen.windows;
    const paint = (width, height) => output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width, height } }, release() {} } });
    // The window says it is the size asked, but its paints say otherwise.
    paint(1921, 1081);
    expect(output.asked).toEqual([[1919, 1079]]);
    // Paints already on their way are not counted again.
    paint(1921, 1081);
    expect(output.asked).toHaveLength(1);
    vi.advanceTimersByTime(FIT_MS);
    paint(1921, 1080);
    expect(output.asked.at(-1)).toEqual([1918, 1079]);
    // One far from the output size is not the system's rounding, and is left alone.
    vi.advanceTimersByTime(FIT_MS);
    paint(1280, 720);
    expect(output.asked).toHaveLength(2);
    // It gives up after a time, and starts again once a frame has gone out.
    for (let tries = 0; tries < FIT_TRIES + 4; tries += 1) {
      vi.advanceTimersByTime(FIT_MS);
      paint(1921, 1080);
    }
    expect(output.asked).toHaveLength(FIT_TRIES);
    paint(1920, 1080);
    vi.advanceTimersByTime(FIT_MS);
    paint(1921, 1080);
    expect(output.asked).toHaveLength(FIT_TRIES + 1);
  } finally {
    vi.useRealTimers();
  }
});

test('on Windows a change of size keeps the name, and a refused size puts a sender back at the size that worked', async () => {
  const seen = await start({ mode: 'output', platform: 'win32', refused: ['3840x2160'] });
  const [output, desk] = seen.windows;
  const going = () => seen.senders.filter((s) => !s.stopped).map((s) => [s.name, s.width, s.height]);
  expect(await seen.ipc['output:set'](from(desk, `${PAGE}desk.html`), { size: '1280x720' })).toEqual({ ok: true });
  expect(going()).toEqual([['pulsr', 1280, 720]]);
  expect([output.getBounds().width, output.getBounds().height]).toEqual([1280, 720]);
  // The old sender has gone by the time a size is refused, so one like it is made again.
  const answer = await seen.ipc['output:set'](from(desk, `${PAGE}desk.html`), { size: '3840x2160' });
  expect(answer).toEqual({ ok: false, why: expect.stringMatching(/Spout.*3840x2160/) });
  expect(going()).toEqual([['pulsr', 1280, 720]]);
  expect([output.getBounds().width, readMode(seen.userData).size]).toEqual([1280, '1280x720']);
  output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1280, height: 720 } }, release() {} } });
  expect(seen.sent.map(({ sender }) => sender)).toEqual([seen.senders.at(-1)]);
  expect(sentOn(desk, 'facts').at(-1)).toMatchObject({ size: { name: '1280x720' }, failure: null });
});

test('a sender that throws as it stops after a change of size is reported, and the new size goes out', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  seen.stopThrows = true;
  try {
    expect(await seen.ipc['output:set'](from(desk, `${PAGE}desk.html`), { size: '1280x720' })).toEqual({ ok: true });
  } finally {
    seen.stopThrows = false;
    warn.mockRestore();
  }
  // The window and the sender are both at the new size, and its frames go out.
  expect([output.getBounds().width, output.getBounds().height]).toEqual([1280, 720]);
  expect(seen.senders.map((s) => s.width)).toEqual([1920, 1280]);
  expect(readMode(seen.userData).size).toBe('1280x720');
  expect(sentOn(desk, 'facts').some((facts) => facts.failure?.kind === 'sender' && /would not stop/.test(facts.failure.detail))).toBe(true);
  output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1280, height: 720 } }, release() {} } });
  expect(seen.sent.map(({ sender }) => sender)).toEqual([seen.senders[1]]);
  expect(sentOn(desk, 'facts').at(-1)).toMatchObject({ size: { name: '1280x720' }, failure: null });
});

test('a sender that throws as it stops still lets output mode close, and quitting with it does not throw', async () => {
  const seen = await start({ mode: 'output', platform: 'darwin' });
  const [output, desk] = seen.windows;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  seen.stopThrows = true;
  try {
    await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: 'preset=moon', sound: null });
    expect([output.destroyed, desk.destroyed]).toEqual([true, true]);
    expect(seen.loaded.at(-1)).toBe(`${PAGE}?playing#preset=moon`);
    expect(readMode(seen.userData).mode).toBe('single');
    expect(sentOn(desk, 'facts').at(-1).failure).toMatchObject({ kind: 'sender', detail: expect.stringMatching(/would not stop/) });
    // And again from output mode, at quit.
    await seen.ipc['mode:switch'](from(seen.windows.at(-1), `${PAGE}#preset=moon`), { mode: 'output', fragment: '', sound: null });
    const again = seen.windows.at(-2);
    seen.app['before-quit']();
    expect(() => seen.app['will-quit']()).not.toThrow();
    expect(again.destroyed).toBe(true);
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    seen.stopThrows = false;
    warn.mockRestore();
  }
});

test('a kept size the sender now refuses opens output mode at the default size instead', async () => {
  const seen = await start({ mode: 'output', size: '3840x2160', platform: 'darwin', refused: ['3840x2160'] });
  expect(seen.loaded).toEqual([`${PAGE}?output`, `${PAGE}desk.html`]);
  const [output, desk] = seen.windows;
  expect([output.options.width, output.options.height]).toEqual([1920, 1080]);
  expect(readMode(seen.userData)).toMatchObject({ mode: 'output', size: '1920x1080' });
  desk.webContents.emit('did-finish-load');
  expect(sentOn(desk, 'notice').at(-1)).toMatch(/3840x2160/);
});

test('the projector is never offered on the desk\'s own display', () => {
  const all = [{ id: 1, label: 'Built-in' }, { id: 2, label: 'Projector' }];
  expect(displaysFor(all, 1)).toEqual([{ id: 2, label: 'Projector' }]);
  expect(displaysFor([all[0]], 1)).toEqual([]);
});

// Output mode with a projector beside the computer's own display, the projector open on it.
async function withProjector() {
  const seen = await start({ mode: 'output', platform: 'darwin', displays: [BUILT_IN, BESIDE] });
  const [output, desk] = seen.windows;
  const fromTheDesk = from(desk, `${PAGE}desk.html`);
  expect(await seen.ipc['output:displays'](fromTheDesk)).toEqual([{ id: 2, label: 'Projector' }]);
  expect(await seen.ipc['output:set'](fromTheDesk, { projector: 2 })).toEqual({ ok: true });
  const projector = seen.windows.at(-1);
  return { seen, output, desk, projector, fromTheDesk };
}

test('the projector opens full screen on the display picked, and keeps the computer awake while open', async () => {
  const { seen, desk, projector, fromTheDesk } = await withProjector();
  expect(seen.loaded.at(-1)).toBe(`${PAGE}projector.html`);
  expect(projector.options).toMatchObject({ ...BESIDE.bounds, frame: false });
  expect(projector.onTop).toBe('screen-saver');
  expect(seen.blockers).toEqual([{ type: 'prevent-display-sleep', stopped: false }]);
  expect(sentOn(desk, 'facts').at(-1).projector).toEqual({ id: 2, label: 'Projector', fps: 0 });
  // The desk's own display is never taken, and off closes it.
  expect((await seen.ipc['output:set'](fromTheDesk, { projector: 1 })).ok).toBe(false);
  expect(await seen.ipc['output:set'](fromTheDesk, { projector: null })).toEqual({ ok: true });
  expect(projector.destroyed).toBe(true);
  expect(seen.blockers[0].stopped).toBe(true);
  expect(sentOn(desk, 'facts').at(-1).projector).toBe(null);
});

test('a restart opens the projector again, and a desk moved onto its display closes it', async () => {
  const { seen, desk, projector, fromTheDesk } = await withProjector();
  expect(await seen.ipc['output:restart'](fromTheDesk)).toEqual({ ok: true });
  expect(projector.destroyed).toBe(true);
  const again = seen.windows.at(-1);
  expect([again.destroyed, seen.loaded.at(-1), seen.blockers.map((b) => b.stopped)]).toEqual([false, `${PAGE}projector.html`, [true, false]]);
  desk.bounds = { ...desk.bounds, x: BESIDE.bounds.x + 100 };
  desk.emit('moved');
  expect(again.destroyed).toBe(true);
  expect(sentOn(desk, 'notice').at(-1)).toMatch(/projector's display/);
  // From there, the computer's own display is the one offered.
  expect(sentOn(desk, 'displays').at(-1)).toEqual([{ id: 1, label: 'Built-in' }]);
});

test('frames go to the projector once it has loaded, never more than two at a time, and it says how many it shows', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { seen, output, desk, projector } = await withProjector();
  const paint = () => output.webContents.emit('paint', { texture: { textureInfo: { codedSize: { width: 1920, height: 1080 } }, release() {} } });
  paint();
  expect(seen.forwards.length).toBe(0);
  projector.webContents.emit('did-finish-load');
  paint();
  paint();
  paint();
  // The third waits on neither of the first two, so it is skipped: the projector skips ahead.
  expect(seen.forwards.map(({ target }) => target)).toEqual([projector.webContents, projector.webContents]);
  expect(seen.sent.length).toBe(4);
  seen.forwards[0].settle();
  await pause(0);
  paint();
  expect(seen.forwards.length).toBe(3);
  // The rate the projector presents reaches the desk with the facts.
  projector.webContents.emit('ipc-message', {}, 'projector:rate', 58);
  vi.advanceTimersByTime(1000);
  expect(sentOn(desk, 'facts').at(-1).projector).toEqual({ id: 2, label: 'Projector', fps: 58 });
});

test('keys pressed on the projector go to the desk, and shortcuts stay the app\'s', async () => {
  const { desk, projector } = await withProjector();
  const press = (input) => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    projector.webContents.emit('before-input-event', event, { type: 'keyDown', isAutoRepeat: false, shift: false, meta: false, control: false, alt: false, ...input });
    return event.prevented;
  };
  expect(press({ key: 'R', code: 'KeyR', shift: true })).toBe(true);
  expect(press({ key: 'Escape', code: 'Escape' })).toBe(true);
  // A key held down and a key let go are not passed on, nor kept by the projector's page;
  // a shortcut such as cmd+W is the app's.
  expect(press({ key: 'r', code: 'KeyR', isAutoRepeat: true })).toBe(true);
  expect(press({ key: 'r', code: 'KeyR', type: 'keyUp' })).toBe(true);
  expect(press({ key: 'w', code: 'KeyW', meta: true })).toBe(false);
  await pause(0);
  // Each press reaches the desk as the person's own act, so that it may open a file chooser.
  expect(desk.webContents.scripts.map(({ userGesture }) => userGesture)).toEqual([true, true]);
  expect(sentOn(desk, 'projector:key')).toEqual([{ key: 'R', code: 'KeyR', shiftKey: true }, { key: 'Escape', code: 'Escape', shiftKey: false }]);
});

test('unplugging the projector\'s display closes it, tells the desk, and the output carries on', async () => {
  const { seen, output, desk, projector } = await withProjector();
  // Another display going leaves it be.
  seen.screen.emit('display-removed', {}, { id: 3 });
  expect(projector.destroyed).toBe(false);
  seen.displays = [BUILT_IN];
  seen.screen.emit('display-removed', {}, BESIDE);
  expect(projector.destroyed).toBe(true);
  expect(sentOn(desk, 'notice').at(-1)).toMatch(/projector.*display/i);
  expect(sentOn(desk, 'facts').at(-1)).toMatchObject({ projector: null, failure: null });
  expect(output.destroyed).toBe(false);
  expect(seen.senders[0].stopped).toBe(false);
  expect(seen.blockers[0].stopped).toBe(true);
  // The desk is told what it may pick from now: nothing.
  expect(sentOn(desk, 'displays').at(-1)).toEqual([]);
});

test('a desk the system moves onto the projector\'s display, when its own goes or changes, closes the projector', async () => {
  for (const change of ['display-removed', 'display-metrics-changed', 'display-added']) {
    const { seen, output, desk, projector } = await withProjector();
    // The desk's own display goes, or the displays are rearranged, and the desk is put on the projector's.
    desk.bounds = { ...desk.bounds, x: BESIDE.bounds.x + 100 };
    if (change === 'display-removed') seen.displays = [BESIDE];
    seen.screen.emit(change, {}, change === 'display-removed' ? BUILT_IN : BESIDE);
    expect(projector.destroyed, change).toBe(true);
    expect(sentOn(desk, 'notice').at(-1), change).toMatch(/projector's display/);
    expect(sentOn(desk, 'facts').at(-1).projector, change).toBe(null);
    expect(seen.blockers[0].stopped, change).toBe(true);
    expect(output.destroyed, change).toBe(false);
    expect(sentOn(desk, 'displays').at(-1), change).toEqual(change === 'display-removed' ? [] : [{ id: 1, label: 'Built-in' }]);
  }
});

test('leaving output mode closes the projector before the sender stops', async () => {
  const { seen, output, projector } = await withProjector();
  await seen.ipc['mode:switch'](from(output, `${PAGE}?output`), { mode: 'single', fragment: '', sound: null });
  expect([projector.destroyed, output.destroyed, seen.senders[0].stopped, seen.blockers[0].stopped]).toEqual([true, true, true, true]);
});

// The preload script, run on stand-ins for Electron's renderer modules and the page's
// window, at `url`. `contextBridge` is how the bridge behaves. Gives the window and what was
// exposed on it the plain way, by key.
function preload(url, contextBridge) {
  const source = readFileSync(new URL('../desktop/preload.cjs', import.meta.url), 'utf8');
  const exposed = {};
  const window = { addEventListener() {}, postMessage() {} };
  const electron = {
    contextBridge: {
      ...contextBridge,
      exposeInMainWorld: (key, api) => {
        exposed[key] = api;
      },
    },
    ipcRenderer: { on() {}, invoke: (channel, ...args) => [channel, ...args], send() {} },
    sharedTexture: { setSharedTextureReceiver() {} },
  };
  new Function('require', 'location', 'window', 'process', source)((name) => (name === 'electron' ? electron : null), new URL(url), window, { argv: [] });
  return { window, exposed };
}

test('the page is given pulsrDesktop, with the output link where the bridge can build it in the page and without it where it cannot', () => {
  // The bridge as Electron has it: the function runs in the page, and nothing is exposed apart.
  const built = preload(PAGE, { executeInMainWorld: ({ func, args }) => func(...args) });
  expect(built.exposed).toEqual({});
  expect(built.window.pulsrDesktop.mode).toBe('single');
  expect(typeof built.window.pulsrDesktop.onLink).toBe('function');
  expect(built.window.pulsrDesktop.listenOsc(9000)).toEqual(['osc:listen', 9000]);
  // Missing, or throwing, the same API is exposed as it was before output mode.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const ways = {
      missing: {},
      throwing: { executeInMainWorld: () => { throw new Error('not supported'); } },
    };
    for (const [way, bridge] of Object.entries(ways)) {
      const { window, exposed } = preload(PAGE, bridge);
      expect(window.pulsrDesktop, way).toBe(undefined);
      const api = exposed.pulsrDesktop;
      expect(api.mode, way).toBe('single');
      expect(api.onLink, way).toBe(undefined);
      for (const name of ['listenOsc', 'closeOsc', 'onOsc', 'addresses', 'saveTake']) expect(typeof api[name], `${way} ${name}`).toBe('function');
      expect(api.saveTake({ name: 'take' }), way).toEqual(['take:save', { name: 'take' }]);
    }
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
  }
});

test('the packaged app carries the Syphon and Spout binding and nothing else from node_modules', () => {
  const config = load(readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8'));
  expect(config.files).toContain('node_modules/@napolab/**');
  expect(config.files).toContain('node_modules/neverthrow/**');
  // The rest of node_modules stays out: the page is already bundled into dist.
  expect(config.files).toContain('!node_modules/**');
  expect(config.files.indexOf('!node_modules/**')).toBeLessThan(config.files.indexOf('node_modules/@napolab/**'));
  expect(config.asarUnpack).toContain('**/@napolab/**');
  expect(config.extraResources).toContainEqual({ from: 'desktop/notices', to: 'notices' });
  expect(config.afterPack).toBe('scripts/after-pack.cjs');
  // The Mac app is for Apple silicon alone, and Windows and Linux are built as they were.
  expect(config.mac.target).toEqual([{ target: 'dmg', arch: 'arm64' }]);
  expect(config.win).toEqual({ target: [{ target: 'nsis', arch: 'x64' }] });
  expect(config.linux).toEqual({
    category: 'AudioVideo',
    icon: 'desktop/icons',
    executableName: 'pulsrgui',
    syncDesktopName: true,
    target: [
      { target: 'deb', arch: ['x64', 'arm64'] },
      { target: 'rpm', arch: ['x64', 'arm64'] },
    ],
  });
});

test('the installers carry every file of the app that another of them loads', () => {
  const config = load(readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8'));
  const packed = config.files.filter((file) => /^desktop\/[\w-]+\.c?js$/.test(file));
  expect(packed).toContain('desktop/main.js');
  for (const file of packed) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const [, loaded] of source.matchAll(/from '\.\/([\w-]+\.c?js)'/g)) expect(config.files, `${file} loads ${loaded}`).toContain(`desktop/${loaded}`);
  }
});

test('the help menu says which version this is and where newer ones are, in either mode', async () => {
  for (const mode of ['single', 'output']) {
    const seen = await start({ mode });
    const about = seen.menu.find((item) => item.role === 'help').submenu.find((item) => item.label === 'About pulsr');
    seen.answer = 2;
    await about.click();
    expect(seen.boxes, mode).toHaveLength(1);
    expect(seen.boxes[0].message).toBe('pulsr 1.2.3-rc4');
    expect(seen.boxes[0].detail).toContain('https://github.com/1337raspberry/pulsrweb/releases');
    // And which graphics adapter the app draws on, for a computer with two.
    expect(seen.boxes[0].detail).toContain('Graphics: Intel a7a0, NVIDIA 28e0 (in use)');
    // Closing it goes nowhere, and asks nothing of the network; its second button opens
    // the releases in the visitor's browser.
    expect(seen.boxes[0].buttons).toEqual(['Check for updates', 'Open GitHub', 'Close']);
    seen.answer = 2;
    await about.click();
    expect(seen.visited).toEqual([]);
    seen.answer = 1;
    await about.click();
    expect(seen.visited).toEqual(['https://github.com/1337raspberry/pulsrweb/releases']);
    expect(seen.requests).toBe(0);
  }
});

test('newer versions are looked for only from the about box, and a newer one is a button away', async () => {
  const seen = await start({ mode: 'single' });
  const about = seen.menu.find((item) => item.role === 'help').submenu.find((item) => item.label === 'About pulsr');
  const page = (tag) => `https://github.com/1337raspberry/pulsrweb/releases/tag/${tag}`;
  // Both boxes are answered with their first button: the check, then what it offers.
  seen.answer = 0;
  seen.forward = page('v1.2.3');
  await about.click();
  expect(seen.boxes[1]).toMatchObject({ message: 'pulsr 1.2.3 is available', buttons: ['Download', 'Close'] });
  expect(seen.visited).toEqual(['https://github.com/1337raspberry/pulsrweb/releases/tag/v1.2.3']);

  // The release this version already is, or an older one, offers nothing to open.
  seen.forward = page('v1.2.2');
  await about.click();
  expect(seen.boxes[3]).toMatchObject({ message: 'pulsr is up to date', buttons: ['Close'] });
  expect(seen.boxes[3].detail).toContain('1.2.3-rc4');
  expect(seen.visited).toHaveLength(1);

  // With no answer, the list of releases is still a button away.
  seen.forward = null;
  await about.click();
  expect(seen.boxes[5]).toMatchObject({ message: 'Could not check for updates', buttons: ['Open GitHub', 'Close'] });
  expect(seen.visited[1]).toBe('https://github.com/1337raspberry/pulsrweb/releases');
});

test('the about box does without the graphics adapter where it cannot be found out', async () => {
  const seen = await start({ mode: 'single', gpu: 'unknown' });
  await seen.menu.find((item) => item.role === 'help').submenu.find((item) => item.label === 'About pulsr').click();
  expect(seen.boxes[0].detail).toMatch(/^Newer versions are on GitHub/);
});

test('the graphics line names each adapter once, and the first as the one in use where none is marked', async () => {
  const line = async (gpu) => {
    const seen = await start({ mode: 'single', gpu });
    await seen.menu.find((item) => item.role === 'help').submenu.find((item) => item.label === 'About pulsr').click();
    return seen.boxes[0].detail.split('\n')[0];
  };
  const nvidia = { active: false, vendorId: 0x10de, deviceId: 0x2c02 };
  const amd = { active: false, vendorId: 0x1002, deviceId: 0x13c0 };
  const software = { active: false, vendorId: 0x1414, deviceId: 0x8c };
  // A desktop with virtual displays on its card: Windows marks none, repeats the card and
  // lists its own software adapter.
  expect(await line([nvidia, amd, nvidia, nvidia, software])).toBe('Graphics: NVIDIA 2c02 (in use), AMD 13c0');
  expect(await line([amd, nvidia, nvidia, nvidia, software])).toBe('Graphics: AMD 13c0 (in use), NVIDIA 2c02');
  // One adapter is in use without saying so; Apple's chips give no device number.
  expect(await line([nvidia, software])).toBe('Graphics: NVIDIA 2c02');
  expect(await line([{ active: true, vendorId: 0x106b, deviceId: 0 }])).toBe('Graphics: Apple');
});

test('on Windows with two adapters the desk may change the one pulsr runs on, which starts the app again on its look', async () => {
  const seen = await start({ mode: 'output', platform: 'win32', preference: 2 });
  const [output, desk] = seen.windows;
  const asking = from(desk, `${PAGE}desk.html`);
  await until(() => sentOn(desk, 'facts').at(-1)?.adapter === 2);
  // Only the desk may ask, and only for a choice Windows has.
  expect(await seen.ipc['adapter:set'](from(output, `${PAGE}?output`), 1)).toEqual({ ok: false, why: 'not allowed' });
  expect(await seen.ipc['adapter:set'](asking, 5)).toMatchObject({ ok: false });
  expect(sentOn(desk, 'notice').at(-1)).toMatch(/graphics adapter was not changed/);
  expect([seen.preferences, seen.relaunches]).toEqual([[], 0]);
  // The look and sound the output page last reported are kept for the start that follows.
  seen.ipc['output:look']({ sender: output.webContents, senderFrame: { url: `${PAGE}?output` } }, { fragment: 'preset=division&palette=solarized', sound: { route: 'test' } });
  expect(await seen.ipc['adapter:set'](asking, 1)).toEqual({ ok: true });
  expect(seen.preferences).toEqual([[process.execPath, 1]]);
  expect([seen.relaunches, seen.quits]).toEqual([1, 1]);
  const again = await start({ mode: 'output', platform: 'win32', preference: 1, userData: seen.userData });
  expect(again.loaded[0]).toBe(`${PAGE}?output&sound=test#preset=division&palette=solarized`);
  // It is used once: the start after that opens as usual.
  const later = await start({ mode: 'output', platform: 'win32', preference: 1, userData: seen.userData });
  expect(later.loaded[0]).toBe(`${PAGE}?output`);
});

test('the desk is offered no choice of adapter where there is one, off Windows, or when Windows refuses', async () => {
  const one = await start({ mode: 'output', platform: 'win32', gpu: [{ active: false, vendorId: 0x10de, deviceId: 0x2c02 }, { active: false, vendorId: 0x1414, deviceId: 0x8c }] });
  await until(() => sentOn(one.windows[1], 'facts').at(-1)?.graphics === 'NVIDIA 2c02');
  expect(sentOn(one.windows[1], 'facts').at(-1).adapter).toBe(null);
  expect(await one.ipc['adapter:set'](from(one.windows[1], `${PAGE}desk.html`), 1)).toMatchObject({ ok: false });
  const mac = await start({ mode: 'output', platform: 'darwin' });
  await until(() => Boolean(sentOn(mac.windows[1], 'facts').at(-1)?.graphics));
  expect(sentOn(mac.windows[1], 'facts').at(-1).adapter).toBe(null);
  const refused = await start({ mode: 'output', platform: 'win32', preference: 'refused' });
  await until(() => sentOn(refused.windows[1], 'facts').at(-1)?.adapter !== null && sentOn(refused.windows[1], 'facts').at(-1)?.adapter !== undefined);
  expect(await refused.ipc['adapter:set'](from(refused.windows[1], `${PAGE}desk.html`), 1)).toEqual({ ok: false, why: 'Windows would not keep the choice' });
  expect([refused.relaunches, refused.quits]).toEqual([0, 0]);
});

test('the Windows installer asks for the high-performance graphics adapter, and leaves a choice already made', () => {
  const config = readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8');
  expect(config).toMatch(/^nsis:\n(?:\s+#.*\n)*\s+include: scripts\/installer\.nsh$/m);
  const script = readFileSync(new URL('../scripts/installer.nsh', import.meta.url), 'utf8');
  expect(script).toContain('Software\\Microsoft\\DirectX\\UserGpuPreferences');
  expect(script).toMatch(/\$\{If\} \$0 == ""\s+WriteRegStr HKCU .*"GpuPreference=2;"/);
  expect(script).toMatch(/\$\{IfNot\} \$\{isUpdated\}\s+DeleteRegValue HKCU/);
});

test('the help menu opens the third-party notices, from the app\'s resources once packaged', async () => {
  const notices = (menu) => menu.find((item) => item.role === 'help').submenu.find((item) => item.label === 'Third-party notices');
  const dev = await start({ mode: 'single', packaged: false });
  notices(dev.menu).click();
  const folder = fileURLToPath(new URL('../desktop/notices', import.meta.url));
  expect(dev.opened).toEqual([folder]);
  const text = readdirSync(folder).map((name) => readFileSync(path.join(folder, name), 'utf8')).join('\n');
  for (const named of ['Syphon', 'Spout2', 'naporin0624', 'neverthrow']) expect(text).toContain(named);
  const was = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  process.resourcesPath = '/Applications/pulsr.app/Contents/Resources';
  try {
    const packed = await start({ mode: 'single', packaged: true, platform: 'win32' });
    notices(packed.menu).click();
    // Joined by the system's own rules, so this holds with Windows' separators too.
    expect(packed.opened).toEqual([path.join(process.resourcesPath, 'notices')]);
  } finally {
    if (was) Object.defineProperty(process, 'resourcesPath', was);
    else delete process.resourcesPath;
  }
});

// Making symbolic links on Windows needs a right the release runner may not have, and the
// hook only ever runs for the Mac app, so this is checked on the other systems.
test.skipIf(process.platform === 'win32')('packing the Mac app puts back the links of the binding\'s framework, which npm drops', async () => {
  const { default: relinkFrameworks } = createRequire(import.meta.url)('../scripts/relink-frameworks.cjs');
  // A framework as it arrives from npm: the top level and Versions/Current are plain copies.
  const appOutDir = mkdtempSync(path.join(tmpdir(), 'pulsr-pack-'));
  const framework = path.join(appOutDir, 'pulsr.app/Contents/Resources/app.asar.unpacked/node_modules/@napolab/texture-bridge-darwin-arm64/Syphon.framework');
  for (const version of ['A', 'Current']) {
    for (const part of ['Headers', 'Resources']) mkdirSync(path.join(framework, 'Versions', version, part), { recursive: true });
    writeFileSync(path.join(framework, 'Versions', version, 'Syphon'), 'binary');
  }
  for (const part of ['Headers', 'Resources']) mkdirSync(path.join(framework, part), { recursive: true });
  writeFileSync(path.join(framework, 'Syphon'), 'binary');
  const context = (electronPlatformName) => ({ electronPlatformName, appOutDir, packager: { appInfo: { productFilename: 'pulsr' } } });
  // Nothing is done for any other system.
  await relinkFrameworks(context('win32'));
  expect(lstatSync(path.join(framework, 'Syphon')).isSymbolicLink()).toBe(false);
  await relinkFrameworks(context('darwin'));
  expect(readlinkSync(path.join(framework, 'Versions/Current'))).toBe('A');
  for (const part of ['Syphon', 'Headers', 'Resources']) expect(readlinkSync(path.join(framework, part))).toBe(`Versions/Current/${part}`);
  // Modules is not in this framework, so no link is made for it.
  expect(readdirSync(framework).sort()).toEqual(['Headers', 'Resources', 'Syphon', 'Versions']);
  expect(readFileSync(path.join(framework, 'Syphon'), 'utf8')).toBe('binary');
});

test('the framework\'s links point with forward slashes, whichever system packs the app', async () => {
  // The hook run under Windows' path rules, on stand-ins for the files it would find.
  const source = readFileSync(new URL('../scripts/relink-frameworks.cjs', import.meta.url), 'utf8');
  const links = [];
  const fs = {
    existsSync: () => true,
    readdirSync: (folder) => (folder.endsWith('@napolab') ? ['texture-bridge-darwin-arm64'] : ['Syphon.framework']),
    rmSync() {},
    symlinkSync: (target) => links.push(target),
  };
  const hook = { exports: {} };
  new Function('require', 'module', 'exports', source)((name) => ({ 'node:fs': fs, 'node:path': path.win32 })[name], hook, hook.exports);
  await hook.exports.default({ electronPlatformName: 'darwin', appOutDir: 'C:\\build\\mac-arm64', packager: { appInfo: { productFilename: 'pulsr' } } });
  expect(links).toEqual(['A', ...['Syphon', 'Headers', 'Modules', 'Resources'].map((part) => `Versions/Current/${part}`)]);
});

test('packing the Windows app puts the C++ runtime beside the Spout binding, which a clean machine lacks', async () => {
  const { default: afterPack } = createRequire(import.meta.url)('../scripts/after-pack.cjs');
  const { RUNTIME } = createRequire(import.meta.url)('../scripts/carry-runtime.cjs');
  const appOutDir = mkdtempSync(path.join(tmpdir(), 'pulsr-pack-'));
  const scope = path.join(appOutDir, 'resources/app.asar.unpacked/node_modules/@napolab');
  const binding = path.join(scope, 'texture-bridge-win32-x64-msvc');
  const plain = path.join(scope, 'texture-bridge-core');
  for (const folder of [binding, plain]) mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(binding, 'index.win32-x64-msvc.node'), 'binary');
  writeFileSync(path.join(plain, 'package.json'), '{}');
  // A stand-in for the packing machine's Windows folder.
  const windows = mkdtempSync(path.join(tmpdir(), 'pulsr-windows-'));
  mkdirSync(path.join(windows, 'System32'));
  const context = (electronPlatformName) => ({ electronPlatformName, appOutDir, packager: { appInfo: { productFilename: 'pulsr' } } });
  const before = process.env.SystemRoot;
  process.env.SystemRoot = windows;
  try {
    // A machine without the runtime makes no installer.
    await expect(afterPack(context('win32'))).rejects.toThrow(/runtime is not on this machine/);
    for (const library of RUNTIME) writeFileSync(path.join(windows, 'System32', library), library);
    // Nothing is done for any other system.
    await afterPack(context('linux'));
    expect(readdirSync(binding)).toEqual(['index.win32-x64-msvc.node']);
    await afterPack(context('win32'));
    for (const library of RUNTIME) expect(readFileSync(path.join(binding, library), 'utf8')).toBe(library);
    // Only the folder that holds the binding itself gets them.
    expect(readdirSync(plain)).toEqual(['package.json']);
    expect(existsSync(path.join(scope, RUNTIME[0]))).toBe(false);
  } finally {
    if (before === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = before;
  }
});
