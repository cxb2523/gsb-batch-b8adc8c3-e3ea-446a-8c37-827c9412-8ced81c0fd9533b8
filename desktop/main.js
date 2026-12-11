// The desktop app: one window showing the same page the site serves, built into `dist`.
// What the app adds is the computer's own sound. Where a browser makes the visitor pick a
// tab or a screen to share, the page's request is answered here, with whatever the
// computer is playing and no picker. It also listens on the network, when the page asks it
// to, for the OSC messages that control surfaces and VJ software send, and hands them on,
// and keeps the takes the page records.
//
// On the systems it is offered on, the app can instead open in output mode: the page draws
// hidden, at a fixed size, and sends its picture to other software through Syphon (on a Mac)
// or Spout (on Windows), while a desk window holds the controls and a preview. The two pages
// talk to each other directly, over a channel this process hands them. A projector window
// can show the picture full screen on another display. Which mode the app is in is kept
// between runs.

import { app, BrowserWindow, dialog, ipcMain, Menu, MessageChannelMain, net, powerSaveBlocker, protocol, screen, session, shell } from 'electron';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PREFERENCES, readPreference, writePreference } from './adapter.js';
import { offered, readMode, senderName, writeMode } from './mode.js';
import { createOutput, displaysFor } from './output.js';
import { listenOsc } from './osc.js';
import { DEFAULT_SIZE, sizeOf } from './sizes.js';
import { keepTake } from './takes.js';
import { check, forwardOf, RELEASES } from './updates.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUILT = path.join(HERE, '..', 'dist');
// The built page is served from an address of the app's own, so that it runs as a site
// does: its paths start at `/` and the browser counts it as secure, which sound capture
// and the analyser's worklet both need.
const SCHEME = 'app';
const HOME = `${SCHEME}://pulsr/`;
// `--dev` shows the page from Vite's dev server instead, for working on it. A packaged app
// ignores it, so that nothing else answering on that port is taken for the app's page.
const DEV = !app.isPackaged && process.argv.includes('--dev');
const START = DEV ? 'http://localhost:8137/' : HOME;
// `--osc-local` hears OSC from this computer alone, which no firewall has to allow.
const OSC_HOST = process.argv.includes('--osc-local') ? '127.0.0.1' : undefined;
// What the page may ask for: sound inputs and capture, the full screen, the clipboard for
// copying a link, MIDI controllers, and a screen kept awake while performing. A request
// for controllers arrives under the name of the wider one, for system exclusive messages,
// though the page asks for none of those.
const ALLOWED = new Set(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write', 'midi', 'midiSysex', 'screen-wake-lock']);
const PRELOAD = path.join(HERE, 'preload.cjs');
// The folder of licences of the code the app carries from others: beside the app's files
// once packaged, and in the source tree otherwise.
const noticesFolder = () => (app.isPackaged ? path.join(process.resourcesPath, 'notices') : path.join(HERE, 'notices'));
// The desk's size the first time it opens, in points.
const DESK_WIDTH = 1440;
const DESK_HEIGHT = 900;
// Milliseconds a page is given to answer with its look before the mode is switched anyway.
const ASK_MS = 2000;
// Milliseconds between the facts of the output sent to the desk and the output page.
const FACTS_MS = 1000;
// The longest look, in characters, carried across a switch of mode.
const MOST_FRAGMENT = 65536;

// Which of the app's pages an address is: 'single', the page as the site has it; 'output',
// the same page drawing hidden for output mode; 'desk' or 'projector'; or null for an
// address that is none of them. The query and the look after `#` may be anything.
function pageOf(url) {
  if (typeof url !== 'string' || !url.startsWith(START)) return null;
  let address;
  try {
    address = new URL(url);
  } catch {
    return null;
  }
  const { pathname } = address;
  if (pathname === '/desk.html') return 'desk';
  if (pathname === '/projector.html') return 'projector';
  if (pathname !== '/' && pathname !== '/index.html') return null;
  return address.searchParams.has('output') ? 'output' : 'single';
}

const ours = (url) => pageOf(url) !== null;

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Chromium on Linux hears the computer's sound through PulseAudio or PipeWire only with
// this switched on.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'PulseaudioLoopbackForScreenShare');

// A file of the built page, or nothing for an address that leads outside it.
function serve(request) {
  const { host, pathname } = new URL(request.url);
  const file = path.join(BUILT, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  const inside = path.relative(BUILT, file);
  if (host !== 'pulsr' || inside.startsWith('..') || path.isAbsolute(inside)) return new Response(null, { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function wire() {
  if (!DEV) protocol.handle(SCHEME, serve);

  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    // Sound inputs only: a request that would open a camera as well is refused.
    const camera = permission === 'media' && (details.mediaTypes ?? []).includes('video');
    callback(ours(details.requestingUrl) && ALLOWED.has(permission) && !camera);
  });

  // The page's request to share a screen. A share has to carry a picture, so it gets the
  // window's own, which the page drops at once; the sound is the computer's.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    if (!request.frame || !ours(request.frame.url)) callback(null);
    else callback({ video: request.frame, audio: 'loopback' });
  });
}

// What is listening for OSC, while the page has asked for it, and a count of the requests
// to listen or to stop, by which a port that opens after a later request is closed again.
let listening = null;
let requests = 0;

function closeOsc() {
  requests += 1;
  listening?.close();
  listening = null;
}

// Listens on `port` and sends the messages meant for pulsr on to `page`. Resolves to
// { ok, port }, or { ok: false, why } where the port cannot be had or a later request
// came in while it was opening.
async function hearOsc(port, page) {
  closeOsc();
  const request = requests;
  const result = await listenOsc(port, (message) => {
    if (!page.isDestroyed() && message.address.startsWith('/pulsr/')) page.send('osc', message);
  }, OSC_HOST);
  if (request !== requests) {
    if (result.ok) result.close();
    return { ok: false, why: 'replaced by a later request' };
  }
  if (!result.ok) return result;
  listening = result;
  return { ok: true, port };
}

// Which mode the app is in, and its windows: the single window, or the hidden output page
// (`output`, from output.js) and the desk.
let mode = 'single';
let single = null;
let output = null;
let desk = null;
let size = sizeOf();
// The look and sound the hidden page is to be opened on again after a restart: those output
// mode started with, then the latest the page has reported keeping.
let outputLook = { fragment: '', sound: null };
// Whether each of output mode's pages has finished loading, for handing them the channel.
const loaded = { output: false, desk: false };
// The binding, once it has been loaded, and the facts timer while output mode is on.
let bridge = null;
let facts = null;
// The graphics adapters as `graphics()` gives them, asked for when output mode starts and
// shown by the desk.
let drawnOn = '';
// Which adapter Windows is asked to run the app on (one of adapter.js's PREFERENCES), for
// the desk to show and change: null anywhere but on Windows with two adapters or more.
let adapterChoice = null;
// A question put to the page that owns the state, waiting on its answer.
let asking = null;
let switching = false;
let quitting = false;

const dataDir = () => app.getPath('userData');
// The page that holds the look, the sound and the bank: the single window's, or the hidden
// output page's.
const owner = () => (mode === 'output' ? 'output' : 'single');
// What every one of the app's pages is told when it starts: whether it can offer output mode.
const startArguments = () => (offered(process.platform) ? ['--pulsr-output-offered'] : []);
// What the picture goes out through here, for telling a page why something did not happen.
const sender = () => senderName(process.platform);

// The makers of graphics adapters, by the vendor number an adapter gives.
const GPU_MAKERS = { 0x10de: 'NVIDIA', 0x8086: 'Intel', 0x1002: 'AMD', 0x106b: 'Apple' };
// The vendor number of Windows' own software adapter (the Basic Render Driver), which is
// on every computer and which nothing here is drawn on.
const SOFTWARE_ADAPTER = 0x1414;

// The computer's graphics adapters, each once, as [{ name, used }]: `used` on the one the
// app draws on.
//
// `devices` is the `gpuDevice` list of Electron's GPU information. An adapter can be in it
// more than once (a virtual display that draws through it is listed as it is), and
// Windows' software adapter is left out. The one in use is the one marked `active`; on
// Windows none may be marked, and there the list starts with the one the app was given,
// which is the one in use.
function adaptersOf(devices) {
  const seen = new Set();
  const real = devices.filter(({ vendorId, deviceId }) => {
    const key = `${vendorId}:${deviceId}`;
    if (vendorId === SOFTWARE_ADAPTER || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const used = real.find(({ active }) => active) ?? real[0];
  return real.map((device) => {
    // Apple's own chips give no device number.
    const maker = GPU_MAKERS[device.vendorId] ?? `vendor ${device.vendorId.toString(16)}`;
    return { name: device.deviceId ? `${maker} ${device.deviceId.toString(16).padStart(4, '0')}` : maker, used: device === used };
  });
}

// Resolves to those adapters, or to none where they cannot be found out.
async function adapters() {
  try {
    const { gpuDevice: devices = [] } = await app.getGPUInfo('basic');
    return adaptersOf(devices);
  } catch {
    return [];
  }
}

// The adapters in a line, such as "NVIDIA 28e0 (in use), Intel a7a0", or '' for none. On a
// computer with two, a Spout receiver gets the picture only when it runs on the same one.
const graphicsLine = (list) => list.map(({ name, used }) => (used && list.length > 1 ? `${name} (in use)` : name)).join(', ');

// Finds out what the desk shows of the graphics adapters: the line, and on Windows with
// more than one adapter the choice kept for the app, which the desk may change.
async function findGraphics() {
  const list = await adapters();
  drawnOn = graphicsLine(list);
  adapterChoice = process.platform === 'win32' && list.length > 1 ? (await readPreference(process.execPath)).preference : null;
  sendFacts();
}

// Where output mode's look and sound are kept from one run of the app to the next, in the
// user data folder: written as the app closes in output mode, and read and removed by the
// start that follows, which opens on them.
const RESUME_FILE = 'pulsr-resume.json';

// Keeps the look and sound the output page last reported, for the next start. Only output
// mode has them to keep; a file that cannot be written leaves the app to open on its
// opening look.
function keepResume() {
  if (mode !== 'output') return;
  try {
    writeFileSync(path.join(dataDir(), RESUME_FILE), JSON.stringify(outputLook));
  } catch {
    // Nothing depends on it.
  }
}

// The look and sound a restart of the app left to open on, or null; the file is removed.
function takeResume() {
  const file = path.join(dataDir(), RESUME_FILE);
  try {
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    rmSync(file, { force: true });
    return readKept(kept);
  } catch {
    return null;
  }
}

// Asks Windows to run the app on another adapter, and starts the app again so that it
// does: a program is given its adapter when it starts. Output mode opens again on the look
// and sound it had. Resolves to { ok } or { ok: false, why }.
async function chooseAdapter(preference) {
  if (adapterChoice === null) return { ok: false, why: 'there is one graphics adapter here' };
  if (!PREFERENCES.includes(preference)) return { ok: false, why: 'not a choice Windows has' };
  if (!(await writePreference(process.execPath, preference))) return { ok: false, why: 'Windows would not keep the choice' };
  keepResume();
  app.relaunch();
  app.quit();
  return { ok: true };
}

// Says which version this is and where newer ones are, from the Help menu, whichever of
// the app's windows are open. Newer versions are looked for only when asked.
async function about() {
  const shown = graphicsLine(await adapters());
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'About pulsr',
    message: `pulsr ${app.getVersion()}`,
    detail: `${shown ? `Graphics: ${shown}\n\n` : ''}Newer versions are on GitHub:\n${RELEASES}`,
    buttons: ['Check for updates', 'Open GitHub', 'Close'],
    defaultId: 2,
    cancelId: 2,
  });
  if (response === 0) await checkUpdates();
  if (response === 1) shell.openExternal(RELEASES);
}

// Asks GitHub which the newest release is and says how this version stands to it, with the way
// to that release's page when it is newer. Nothing is downloaded or installed here.
async function checkUpdates() {
  const current = app.getVersion();
  const found = await check(current, (address) => forwardOf(net, address));
  const said = {
    newer: { message: `pulsr ${found.version} is available`, detail: `This is pulsr ${current}. The download is on the release's page.`, button: 'Download' },
    current: { message: 'pulsr is up to date', detail: `This is pulsr ${current}. The latest release is ${found.version}.` },
    unknown: { message: 'Could not check for updates', detail: `GitHub could not be reached. Newer versions are listed at:\n${RELEASES}`, button: 'Open GitHub' },
  }[found.state];
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'Check for updates',
    message: said.message,
    detail: said.detail,
    buttons: said.button ? [said.button, 'Close'] : ['Close'],
    defaultId: 0,
    cancelId: said.button ? 1 : 0,
  });
  if (said.button && response === 0) shell.openExternal(found.url ?? RELEASES);
}

function menu() {
  const mac = process.platform === 'darwin';
  const outputItem = offered(process.platform)
    ? [{ type: 'separator' }, { label: 'Output mode', type: 'checkbox', checked: mode === 'output', accelerator: 'CmdOrCtrl+Shift+O', click: () => askSwitch(mode === 'output' ? 'single' : 'output') }]
    : [];
  // Closing the desk goes back to the single window, so where output mode is offered the
  // menu has to hold a way to quit from it: a Mac's app menu does, and Windows gets a File
  // menu for it.
  const fileMenu = !mac && offered(process.platform) ? [{ role: 'fileMenu' }] : [];
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    ...fileMenu,
    // Copy, paste and select all in the options' text box: on a Mac those keys work only
    // through this menu.
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'reload' }, { role: 'toggleDevTools' }, ...outputItem] },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'About pulsr', click: about },
        { label: 'Third-party notices', click: () => shell.openPath(noticesFolder()) },
      ],
    },
  ]);
}

// What every visible window of the app does: links leave for the visitor's browser, and the
// window stays on the app's own pages.
function keepOnPage(window) {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!ours(url)) event.preventDefault();
  });
}

// Tells a page that has just been opened why something did not happen, once it has loaded.
function tellOnLoad(window, text) {
  if (!text) return;
  window.webContents.once('did-finish-load', () => {
    if (!window.isDestroyed()) window.webContents.send('notice', text);
  });
}

// The single window, opening on `fragment`, the look as a link gives it, if there is one.
// `playing` opens it past its cover, as it is opened from output mode, where the sound has
// been chosen already: on the `sound` it is handed, or stopped and ready to start.
function openSingle({ fragment = '', notice = '', playing = false, sound = null } = {}) {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 420,
    minHeight: 320,
    title: 'pulsr',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    show: false,
    // The page's way of asking for what only the app can do. The page itself stays sandboxed.
    webPreferences: { preload: PRELOAD, additionalArguments: startArguments() },
  });
  single = window;
  window.on('closed', () => {
    closeOsc();
    if (single === window) single = null;
  });
  window.once('ready-to-show', () => window.show());
  keepOnPage(window);
  tellOnLoad(window, notice);
  window.loadURL(`${START}${playing ? `?playing${soundQuery(sound)}` : ''}${fragment ? `#${fragment}` : ''}`);
}

// The sound a page is to start with, as the part of its address that says so.
function soundQuery(sound) {
  if (sound?.route === 'system') return '&sound=system';
  if (sound?.route === 'test') return '&sound=test';
  if (sound?.route === 'mic') return `&sound=mic${sound.input ? `&input=${encodeURIComponent(sound.input)}` : ''}`;
  return '';
}

// The output page's address: the hidden page, the sound to start with, and the look.
function outputAddress({ fragment = '', sound = null } = {}) {
  return `${START}?output${soundQuery(sound)}${fragment ? `#${fragment}` : ''}`;
}

// Loads the binding, the first time output mode starts. Resolves to null, or to why output
// mode cannot start here.
async function loadBridge() {
  if (!offered(process.platform)) return 'Output mode is not offered on this system, so pulsr opened in its single window';
  if (bridge) return null;
  try {
    // The forward to the projector is apart from the rest, since it needs Electron.
    const [core, forwarding] = await Promise.all([import('@napolab/texture-bridge-core'), import('@napolab/texture-bridge-core/electron')]);
    bridge = { ...core, forwardSharedTexture: forwarding.forwardSharedTexture };
    return null;
  } catch (error) {
    return `Output mode could not start: the ${sender()} binding did not load (${error.message})`;
  }
}

// Why the hidden page could not be made again, while it cannot.
let unmade = null;

// What the desk shows of the output: its size, name, frame rate, projector and failure.
function factsNow() {
  if (output) return output.facts();
  return { size: { name: size.name, width: size.width, height: size.height }, name: 'pulsr', fps: 0, projector: null, failure: unmade };
}

function sendFacts() {
  const now = { ...factsNow(), graphics: drawnOn, adapter: adapterChoice };
  for (const window of [output?.window, desk]) if (window && !window.isDestroyed()) window.webContents.send('facts', now);
}

// Once both output pages have loaded, each is handed one end of a new channel, over which
// they talk directly. A page that loads again gets a new channel, and so does the other.
function link() {
  if (!output || !desk || !loaded.output || !loaded.desk) return;
  const { port1, port2 } = new MessageChannelMain();
  output.window.webContents.postMessage('link', null, [port1]);
  desk.webContents.postMessage('link', null, [port2]);
}

// Sends the desk `text`, why something happened or did not.
function tellDesk(text) {
  if (desk && !desk.isDestroyed()) desk.webContents.send('notice', text);
}

// The display the desk is on, which is never offered for the projector.
const deskDisplay = () => (desk && !desk.isDestroyed() ? screen.getDisplayMatching(desk.getBounds()).id : null);
// The displays the projector may be opened on.
const projectorDisplays = () => displaysFor(screen.getAllDisplays(), deskDisplay());

// Tells the desk which displays it may now offer the projector on.
function sendDisplays() {
  if (desk && !desk.isDestroyed()) desk.webContents.send('displays', projectorDisplays());
}

// After the desk has moved, or the displays have changed under it, as when the system moves
// the desk off a display that has gone: a desk now on the projector's display would be
// covered by it, so the projector closes. Then the desk is told what it may pick.
function displaysChanged() {
  const shown = output?.facts().projector;
  if (shown && shown.id === deskDisplay()) {
    output.projector(null);
    tellDesk('The desk is now on the projector\'s display, so the projector has closed');
    sendFacts();
  }
  sendDisplays();
}

// Opens the projector on the display with `id`, if it is one the desk may pick.
function showProjector(id) {
  const display = projectorDisplays().some((offered) => offered.id === id) && screen.getAllDisplays().find((shown) => shown.id === id);
  if (!display) return { ok: false, why: 'that display is not offered for the projector' };
  output.projector(display);
  return { ok: true };
}

// The hidden output page on `url`. Throws, having made nothing, if the sender will not start.
function makeOutput(url) {
  const made = createOutput({
    BrowserWindow,
    bridge,
    size,
    preload: PRELOAD,
    url,
    additionalArguments: startArguments(),
    report: (kind) => {
      if (kind === 'projector') tellDesk(`The projector's display has gone, so the projector has closed; the picture still goes out to ${sender()}`);
      sendFacts();
    },
    onPreview: (frame) => {
      if (desk && !desk.isDestroyed()) desk.webContents.send('preview', frame);
    },
    projectorUrl: `${START}projector.html`,
    screen,
    powerSaveBlocker,
    // A key pressed on the projector, done as if pressed on the desk. The press was the
    // person's own, so the desk is first given the user activation it would have had,
    // without which it may not open its file chooser or its list of inputs.
    onProjectorKey: (press) => {
      if (!desk || desk.isDestroyed()) return;
      const page = desk.webContents;
      const hand = () => {
        if (!page.isDestroyed()) page.send('projector:key', press);
      };
      page.executeJavaScript('undefined', true).then(hand, hand);
    },
  });
  output = made;
  unmade = null;
  loaded.output = false;
  made.window.on('closed', closeOsc);
  made.window.webContents.on('did-finish-load', () => {
    if (output !== made) return;
    loaded.output = true;
    link();
  });
  return made;
}

function stopOutput() {
  output?.stop();
  output = null;
}

// The desk where it was last left, if that is still on a display, or at its first size.
function deskPlace() {
  const kept = readMode(dataDir()).desk;
  const shown = kept && screen.getAllDisplays().some(({ workArea: area }) => (
    kept.x < area.x + area.width && kept.x + kept.width > area.x && kept.y < area.y + area.height && kept.y + kept.height > area.y
  ));
  return shown ? kept : { width: DESK_WIDTH, height: DESK_HEIGHT };
}

function keepDeskPlace() {
  if (desk && !desk.isDestroyed()) writeMode(dataDir(), { desk: desk.getBounds() });
}

function openDesk() {
  const window = new BrowserWindow({
    ...deskPlace(),
    minWidth: 420,
    minHeight: 320,
    title: 'pulsr desk',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: PRELOAD, additionalArguments: startArguments() },
  });
  desk = window;
  loaded.desk = false;
  window.once('ready-to-show', () => window.show());
  keepOnPage(window);
  window.on('moved', () => {
    keepDeskPlace();
    displaysChanged();
  });
  window.on('resized', keepDeskPlace);
  // Closing the desk closes the app and leaves it in output mode, so that it opens on the
  // desk again, with the look and the sound it had. The way back to the single window is
  // the desk's own button for it, and the menu.
  window.on('close', () => {
    keepDeskPlace();
    if (quitting || switching) return;
    quitting = true;
    keepResume();
    app.quit();
  });
  // A desk that went without asking, as a page's own `window.close()` does, still leaves
  // output mode: the app is never left with a hidden picture and no window.
  window.on('closed', () => {
    if (desk !== window) return;
    desk = null;
    if (!quitting && !switching && mode === 'output') askSwitch('single');
  });
  window.webContents.on('did-finish-load', () => {
    if (desk !== window) return;
    loaded.desk = true;
    link();
  });
  window.loadURL(`${START}desk.html`);
}

// Opens output mode's windows, the binding loaded. Resolves to null, or to why it could not
// start, in which case nothing has been opened.
async function openOutput(look = {}) {
  const why = await loadBridge();
  if (why) return why;
  outputLook = { fragment: look.fragment ?? '', sound: look.sound ?? null };
  const url = outputAddress(look);
  // A size kept from before that the sender now refuses gives way to the default.
  let notice = '';
  try {
    makeOutput(url);
  } catch (error) {
    if (size.name === DEFAULT_SIZE.name) return `Output mode could not start: ${sender()} would not take the picture (${error.message})`;
    const refused = size.name;
    size = DEFAULT_SIZE;
    try {
      makeOutput(url);
    } catch (again) {
      return `Output mode could not start: ${sender()} would not take the picture (${again.message})`;
    }
    writeMode(dataDir(), { size: size.name });
    notice = `${sender()} would not take the picture at ${refused} (${error.message}), so it goes out at ${size.name}`;
  }
  openDesk();
  tellOnLoad(desk, notice);
  findGraphics();
  facts = setInterval(sendFacts, FACTS_MS);
  facts.unref?.();
  return null;
}

function closeOutput() {
  clearInterval(facts);
  facts = null;
  keepDeskPlace();
  stopOutput();
  if (desk && !desk.isDestroyed()) desk.destroy();
  desk = null;
}

// Opens the windows of `to`, closing those of the mode the app is in. `look` is what the
// page that owned the state answered: the look as a link's fragment and the sound to carry
// on with. Output mode is started before the single window closes, so a start that fails
// leaves the single window as it was, told why.
async function switchTo(to, look = {}) {
  if (switching) return { ok: false, why: 'already switching' };
  clearTimeout(asking?.timer);
  asking = null;
  if (to === mode) return { ok: true };
  switching = true;
  try {
    if (to === 'output') {
      const why = await openOutput(look);
      if (why) {
        if (single && !single.isDestroyed()) single.webContents.send('notice', why);
        else openSingle({ fragment: look.fragment, notice: why });
        return { ok: false, why };
      }
      const was = single;
      mode = 'output';
      if (was && !was.isDestroyed()) was.destroy();
    } else {
      closeOutput();
      mode = 'single';
      openSingle({ fragment: look.fragment, playing: true, sound: look.sound });
    }
    writeMode(dataDir(), { mode, size: size.name });
    return { ok: true };
  } finally {
    switching = false;
    // The menu's tick follows the mode the app is in, whether or not the switch happened.
    Menu.setApplicationMenu(menu());
  }
}

// Asks the page that owns the state for its look and sound, to switch to `to` with them. A
// page that does not answer within ASK_MS is switched anyway, with neither.
function askSwitch(to) {
  if (switching || to === mode || asking) return;
  const page = owner() === 'output' ? output?.window : single;
  if (!page || page.isDestroyed()) {
    switchTo(to);
    return;
  }
  asking = { to, timer: setTimeout(() => switchTo(to), ASK_MS) };
  page.webContents.send('mode:ask', { mode: to });
}

// A sound a page hands over to start again with, if it is one of `routes`: 'system', this
// computer's own; 'mic', an input by its device id; 'test', the test signal. Anything else,
// files included, which have to be picked again, is no sound.
function readSound(sound, routes) {
  if (!routes.includes(sound?.route)) return null;
  if (sound.route === 'mic') return { route: 'mic', input: typeof sound.input === 'string' ? sound.input : '' };
  return { route: sound.route };
}

// A page's answer, if it is one: the mode to switch to, the look and the sound.
function readSwitch(answer) {
  if (!answer || typeof answer !== 'object' || !['single', 'output'].includes(answer.mode)) return null;
  const fragment = typeof answer.fragment === 'string' && answer.fragment.length <= MOST_FRAGMENT ? answer.fragment : '';
  // The test signal is carried to the single window, which needs nothing picked for it.
  return { mode: answer.mode, fragment, sound: readSound(answer.sound, answer.mode === 'single' ? ['system', 'mic', 'test'] : ['system', 'mic']) };
}

// What the output page reports keeping, for a restart, if it is that: the look as a link's
// fragment (which the page that opens on it reads as any link) and the sound. Null for
// anything else, which leaves what was kept before.
function readKept(kept) {
  if (!kept || typeof kept !== 'object' || typeof kept.fragment !== 'string' || kept.fragment.length > MOST_FRAGMENT) return null;
  return { fragment: kept.fragment, sound: readSound(kept.sound, ['system', 'mic', 'test']) };
}

// Opens the app in the mode it was left in. Output mode that cannot start here opens the
// single window instead, keeps that, and tells the page why.
async function begin() {
  const kept = readMode(dataDir());
  size = sizeOf(kept.size);
  if (kept.mode === 'output') {
    const why = await openOutput(takeResume() ?? undefined);
    if (!why) {
      mode = 'output';
      Menu.setApplicationMenu(menu());
      return;
    }
    writeMode(dataDir(), { mode: 'single' });
    mode = 'single';
    Menu.setApplicationMenu(menu());
    openSingle({ notice: why });
    return;
  }
  mode = 'single';
  Menu.setApplicationMenu(menu());
  openSingle();
}

// One app at a time: starting it again brings the window that is open to the front: the
// desk in output mode.
const first = app.requestSingleInstanceLock();
if (!first) app.quit();

app.on('second-instance', () => {
  const window = BrowserWindow.getAllWindows().find((shown) => shown === (mode === 'output' ? desk : single)) ?? BrowserWindow.getAllWindows()[0];
  if (!window) {
    begin();
    return;
  }
  if (window.isMinimized()) window.restore();
  window.focus();
});

app.on('before-quit', () => {
  quitting = true;
  keepDeskPlace();
  keepResume();
});
app.on('will-quit', () => {
  clearInterval(facts);
  stopOutput();
});

if (first) app.whenReady().then(() => {
  wire();
  // The addresses other devices reach this computer at, for the page to show a sender.
  ipcMain.handle('osc:addresses', (event) => (ours(event.senderFrame?.url)
    ? Object.values(os.networkInterfaces()).flat().filter((at) => at && at.family === 'IPv4' && !at.internal).map((at) => at.address)
    : []));
  // OSC is heard by the page that owns the state, and handed only to it.
  const owns = (event) => pageOf(event.senderFrame?.url) === owner();
  ipcMain.handle('osc:listen', (event, port) => (owns(event) ? hearOsc(port, event.sender) : { ok: false, why: 'not allowed' }));
  ipcMain.handle('osc:close', (event) => {
    if (!owns(event)) return { ok: false, why: 'not allowed' };
    closeOsc();
    return { ok: true };
  });
  // A take the page recorded, kept in the computer's videos folder.
  ipcMain.handle('take:save', async (event, take) => {
    if (!ours(event.senderFrame?.url)) return { ok: false, why: 'not allowed' };
    try {
      return await keepTake(path.join(app.getPath('videos'), 'pulsr'), take);
    } catch (error) {
      return { ok: false, why: error.message };
    }
  });

  // A switch of mode. From the page that owns the state it is that page's answer, with its
  // look and sound; from the desk it is a request, put to the output page as a question.
  ipcMain.handle('mode:switch', (event, answer) => {
    const asked = readSwitch(answer);
    const page = pageOf(event.senderFrame?.url);
    if (!asked) return { ok: false, why: 'not understood' };
    if (page === owner()) return switchTo(asked.mode, asked);
    if (page === 'desk') {
      askSwitch(asked.mode);
      return { ok: true };
    }
    return { ok: false, why: 'not allowed' };
  });

  // What only the desk asks of output mode.
  const fromDesk = (event) => mode === 'output' && pageOf(event.senderFrame?.url) === 'desk';
  // The look and sound the output page keeps reporting, which a restart after a crash or a
  // stall opens it on again, since a page that has gone cannot be asked. Only the hidden
  // page that is up now is heard.
  ipcMain.on('output:look', (event, kept) => {
    if (mode !== 'output' || !output || event.sender !== output.window.webContents || pageOf(event.senderFrame?.url) !== 'output') return;
    const look = readKept(kept);
    if (look) outputLook = look;
  });
  // The desk's pointer on its preview, replayed on the hidden page.
  ipcMain.on('output:drag', (event, pointer) => {
    if (fromDesk(event) && pointer && typeof pointer === 'object') output?.drag(pointer);
  });
  // A new output size, or the projector opened on a display (by its id) or closed (null).
  ipcMain.handle('output:set', (event, change) => {
    if (!fromDesk(event)) return { ok: false, why: 'not allowed' };
    if (change?.projector === null || Number.isInteger(change?.projector)) {
      let result = { ok: true };
      if (!output) result = { ok: false, why: 'the output is not running' };
      else if (change.projector === null) output.projector(null);
      else result = showProjector(change.projector);
      sendFacts();
      if (!result.ok) return result;
    }
    if (typeof change?.size === 'string' && sizeOf(change.size).name === change.size) {
      const next = sizeOf(change.size);
      // Only a size the sender has taken is kept; a refused one leaves the last that worked.
      const result = output ? output.resize(next) : { ok: true };
      if (!result.ok) {
        const why = `${sender()} would not take the picture at ${next.name} (${result.why}), so it stays at ${size.name}`;
        tellDesk(why);
        sendFacts();
        return { ok: false, why };
      }
      size = next;
      writeMode(dataDir(), { size: size.name });
      sendFacts();
    }
    return { ok: true };
  });
  // The displays the desk may offer the projector on: every one but its own.
  // The graphics adapter Windows runs the app on, changed from the desk: the app starts again.
  ipcMain.handle('adapter:set', async (event, preference) => {
    if (!fromDesk(event)) return { ok: false, why: 'not allowed' };
    const result = await chooseAdapter(preference);
    if (!result.ok) tellDesk(`The graphics adapter was not changed: ${result.why}.`);
    return result;
  });
  ipcMain.handle('output:displays', (event) => (fromDesk(event) ? projectorDisplays() : []));
  // Whenever a display comes, goes or changes, the desk may have been moved with it.
  for (const change of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(change, displaysChanged);
  // The hidden page made again after a crash or a stall, on the look and sound it last
  // reported. A projector that was open opens again on its display.
  ipcMain.handle('output:restart', (event) => {
    if (!fromDesk(event)) return { ok: false, why: 'not allowed' };
    const projectorWas = output?.facts().projector?.id;
    stopOutput();
    let result = { ok: true };
    try {
      makeOutput(outputAddress(outputLook));
      if (projectorWas !== undefined) showProjector(projectorWas);
    } catch (error) {
      // The desk stays, says why, and can try again.
      unmade = { kind: 'sender', detail: error.message };
      result = { ok: false, why: error.message };
    }
    sendFacts();
    return result;
  });

  begin();
  // A Mac's apps stay open without a window, and get one back from the dock.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) begin();
  });
});

app.on('window-all-closed', () => {
  // A switch of mode closes one mode's windows before it opens the other's, and for that
  // moment none is open: not the end of the app.
  if (switching) return;
  if (process.platform !== 'darwin') app.quit();
});
