// Stand-ins for the page's controls, for the desktop app's hidden output page. They have the
// shape of what `createControls` makes, but they draw nothing: what the real controls would
// show is put in the state the page publishes to its control desk, part by part, and the
// desk's actions take the place of their buttons (see actions.js).
//
// What each part holds, as published:
// - `view`: 'waiting', 'live' or 'stopped';
// - `values`: every setting by name;
// - `bank`: { slots, on }, the bank's filled slots and the slot that is on (0 for none);
// - `rolling`: { locked, flat, wild, auto }, what a random look leaves alone, whether it
//   keeps out of 3D scenes and goes further, and how the look changes by itself;
// - `switches`: { blackout, freeze };
// - `sound`: { status: { text, label } | null, hint, standing, files, progress, inputs,
//   level, source }: what the status line says and what its stop or start button does next,
//   its passing and standing lines, whether files are up and where the one that is up has
//   got to ({ time, duration } in seconds, or null), the inputs on offer ({ list, current },
//   or null), the loudest peak since the last stats and the kind of sound coming in;
// - `control`: { keys, midi, learn, heard, osc, desktop, diagnostics, tempo }: the status
//   line's keys by letter ({ label, shown, pressed, tip }), what the midi and learn buttons
//   say, the last thing heard from a controller and from the network, the OSC setup
//   ({ on, port, why }), the diagnostics ({ open, stats, log }), and the tapped tempo in
//   beats a minute (0 while the beat is the music's own).
// The `output` part is the desktop app's own facts, put by the page as they arrive.
import { explainFailure } from '../ui/intro.js';
import { statsText } from '../ui/diagnostics.js';
import { LOCKS } from '../roll.js';

// How often the last things heard from a controller and from the network are read, as the
// options panel reads them, in ms.
const HEARD_EVERY_MS = 250;
// How many lines of the log are published, as the diagnostics panel shows.
const LOG_SHOWN = 14;
// The ports OSC may listen on, as the options offer them.
const OSC_PORTS = { least: 1024, most: 65535 };

// What of an OSC change asked for by the desk can be put on: `on`, and a port in range.
function oscChange(change) {
  const asked = {};
  if (typeof change?.on === 'boolean') asked.on = change.on;
  if (Number.isInteger(change?.port) && change.port >= OSC_PORTS.least && change.port <= OSC_PORTS.most) asked.port = change.port;
  return asked;
}

// `publisher` is the link's (createPublisher in src/link/state.js), and `where` the setup
// the page is on, for the words that explain a failed start. `on` is accepted for the
// shape's sake: the stand-ins have no buttons of their own to call it from.
export function createRemoteControls({ publisher, where = {}, on: _on = {} }) {
  const parts = {
    sound: { status: null, hint: '', standing: '', files: false, progress: null, inputs: null, level: 0, source: 'none' },
    control: { keys: {}, midi: 'connect midi', learn: 'learn', heard: null, osc: null, desktop: false, diagnostics: { open: false, stats: '', log: [] }, tempo: 0 },
  };
  // What was last put of each part, as text, so that a part is sent again only when it changes.
  const sent = {};
  function publish(name, value = parts[name]) {
    const text = JSON.stringify(value);
    if (sent[name] === text) return;
    sent[name] = text;
    publisher.put(name, value);
  }
  const sound = (change) => {
    Object.assign(parts.sound, change);
    publish('sound');
  };
  const control = (change) => {
    Object.assign(parts.control, change);
    publish('control');
  };

  const status = {
    show(text, label) {
      sound({ status: { text, label }, hint: '' });
    },
    say(text) {
      sound({ status: { ...(parts.sound.status ?? { label: '' }), text } });
    },
    hide() {
      sound({ status: null, hint: '' });
    },
    // Shows `text` as the hint, or with nothing given says what the hint is ('' for none).
    hint(text) {
      if (text === undefined) return parts.sound.hint;
      sound({ hint: text });
    },
    stand(text) {
      sound({ standing: text });
    },
    stir() {},
    addKey(letter, label) {
      const key = { label, shown: true, pressed: false, tip: '' };
      const change = (to) => {
        Object.assign(key, to);
        control({ keys: { ...parts.control.keys, [letter]: { ...key } } });
      };
      change({});
      return {
        show: (shown) => change({ shown: Boolean(shown) }),
        press: (pressed) => change({ pressed: Boolean(pressed) }),
        tip: (tip) => change({ tip }),
      };
    },
  };

  // The introduction is never shown; only its words for a failed start are needed.
  const intro = {
    open() {},
    hide() {},
    fail() {},
    setBusy() {},
    showGuide() {},
    explain: (route, result) => explainFailure(where, route, result),
  };

  // The desk shows the inputs; the output page only says what they are.
  const inputs = {
    open(list, current) {
      sound({ inputs: { list: list.map(({ id, label, loopback }) => ({ id, label, loopback: Boolean(loopback) })), current: current ?? null } });
    },
    close() {
      sound({ inputs: null });
    },
    get isOpen() {
      return false;
    },
  };

  const transport = {
    update(now) {
      sound({ progress: now ? { time: now.time, duration: now.duration } : null });
    },
  };

  const lines = [];
  const started = performance.now();
  let lastTick = performance.now();
  const showDiagnostics = (change) => control({ diagnostics: { ...parts.control.diagnostics, ...change } });
  const diagnostics = {
    log(text) {
      const stamp = ((performance.now() - started) / 1000).toFixed(1).padStart(6);
      lines.push(`${stamp}  ${text}`);
      showDiagnostics({ log: lines.slice(-LOG_SHOWN) });
    },
    tick(counts) {
      const now = performance.now();
      const span = (now - lastTick) / 1000;
      lastTick = now;
      sound({ level: counts.peak, source: counts.kind });
      showDiagnostics({ stats: statsText(counts, span) });
    },
    // Opens or closes the desk's diagnostics: `open` says which, and with nothing given it changes over.
    toggle(open = !parts.control.diagnostics.open) {
      showDiagnostics({ open: Boolean(open) });
    },
    report() {
      return ['pulsr output page report', `agent: ${navigator.userAgent}`, parts.control.diagnostics.stats, ''].concat(lines).join('\n');
    },
  };

  // The control list and the file chooser belong to the desk.
  const list = { show() {}, hide() {}, toggle() {}, refresh() {} };
  const picker = { open() {} };

  // The view is published; the flags that show or hide controls are kept, and the one the
  // desk needs, whether files are up, published with the sound.
  let view = null;
  const flags = new Set();
  const page = {
    view: () => view,
    setView(next) {
      view = next;
      publish('view', view);
    },
    flag(name, on) {
      if (on) flags.add(name);
      else flags.delete(name);
      if (name === 'files') sound({ files: Boolean(on) });
    },
    has: (name) => flags.has(name),
  };

  // The options: nothing is drawn, every part they would show is published, and their
  // callbacks are kept in `kept`, under the names of the desk's actions, for actions.js.
  // Those that change something the options would show by themselves publish it too.
  function makePanel(args) {
    const rolled = args.rolling;
    const rolling = { locked: [...rolled.locked], flat: Boolean(rolled.flat), wild: false, auto: { ...rolled.auto } };
    const showRolling = (change) => {
      Object.assign(rolling, change);
      publish('rolling', rolling);
    };
    const readHeard = () => control({ heard: { ...args.control.heard }, osc: { ...args.control.osc } });
    control({ desktop: Boolean(args.control.desktop) });
    readHeard();
    showRolling({});
    setInterval(readHeard, HEARD_EVERY_MS);

    const kept = {
      putBack: (name) => args.onPutBack(name),
      toFront: () => args.onResetView(),
      pasteLook: (text) => args.onPasteLook(text),
      save: (n) => args.bank.onSave(n),
      rename: (n, name) => args.bank.onRename(n, name),
      remove: (n) => args.bank.onRemove(n),
      keepNew: () => args.bank.onNew(),
      lock(name, on) {
        if (!Object.hasOwn(LOCKS, name)) return;
        showRolling({ locked: on ? [...new Set([...rolling.locked, name])] : rolling.locked.filter((other) => other !== name) });
        rolled.onLock(name, on);
      },
      flat(on) {
        showRolling({ flat: on });
        rolled.onFlat(on);
      },
      wild(on) {
        showRolling({ wild: on });
        args.onWild(on);
      },
      auto: (change) => rolled.onAuto(change),
      async midiConnect() {
        const text = await args.control.onConnect();
        control({ midi: text });
        return text;
      },
      async midiLearn(target) {
        const text = await args.control.onLearn(target);
        control({ learn: text });
        return text;
      },
      midiForget(target) {
        const text = args.control.onForget(target);
        control({ learn: text });
        return text;
      },
      async osc(change) {
        await args.control.onOsc(oscChange(change));
        readHeard();
      },
    };

    const panel = {
      kept,
      show() {},
      hide() {},
      toggle() {},
      step() {},
      refresh: () => publish('values', { ...args.values }),
      showBank: (slots, on) => publish('bank', { slots, on }),
      showAuto: (auto) => showRolling({ auto: { ...auto } }),
      showMidi: (text) => control({ midi: text }),
      showLearn: (text) => control({ learn: text }),
      // The options have no place for the tempo; the desk shows it beside tap.
      showTempo: (tempo) => control({ tempo: Number.isFinite(tempo) && tempo > 0 ? tempo : 0 }),
      showSwitches: (on) => publish('switches', { blackout: Boolean(on.blackout), freeze: Boolean(on.freeze) }),
    };
    // As the options show them when they are made.
    panel.refresh();
    panel.showSwitches({});
    return panel;
  }

  return { status, intro, inputs, transport, diagnostics, list, picker, page, makePanel };
}
