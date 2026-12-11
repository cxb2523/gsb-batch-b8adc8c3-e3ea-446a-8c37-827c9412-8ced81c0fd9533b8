// MIDI in: a controller's pads, keys and knobs, read through the browser's Web MIDI.
//
// Three kinds of message are listened for. A note (a pad or a key going down) and a
// program change are presses; a control change (a knob, a fader, or a button that sends
// one) carries a position from 0 to 1. Which target each is tied to is the mapping's
// business: what was learned on this device, and for anything not learned, the bank's
// slots on the pads and on program changes.
import { PAD_SLOTS, readTarget } from './targets.js';

// The note most pad controllers give their first pad.
export const FIRST_PAD = 36;

// What `data`, the bytes of one message, says: { kind, number, value, channel }, with
// `value` from 0 to 1 and `channel` from 1 to 16. Null for anything not listened for,
// a note being let go among them.
export function readMidi(data) {
  if (!data || data.length < 2) return null;
  const status = data[0] & 0xf0;
  const channel = (data[0] & 0x0f) + 1;
  const number = data[1] & 0x7f;
  if (status === 0xc0) return { kind: 'program', number, value: 1, channel };
  if (data.length < 3) return null;
  const value = (data[2] & 0x7f) / 127;
  if (status === 0x90 && value > 0) return { kind: 'note', number, value, channel };
  if (status === 0xb0) return { kind: 'cc', number, value, channel };
  return null;
}

// What a message is known by in the mapping, and shown as. The channel is left out, so a
// control does the same on whichever channel its controller sends.
export const keyOf = (message) => `${message.kind} ${message.number}`;

// `saved` is what entries() returned on an earlier visit.
export function createMapping(saved = {}) {
  const learned = new Map();
  // Each saved tie is kept under its target's present name, so that one saved under a name
  // an action went by before is shown, and can be untied, as the action is now called.
  if (saved && typeof saved === 'object') {
    for (const [key, target] of Object.entries(saved)) {
      const to = /^(note|cc|program) \d{1,3}$/.test(key) ? readTarget(target) : null;
      if (to) learned.set(key, `${to.kind}:${to.name}`);
    }
  }

  // Ties the control that sent `message` to `target`, in place of whatever it did before.
  function bind(message, target) {
    learned.set(keyOf(message), target);
  }

  // Unties every control from `target`. Returns how many there were.
  function forget(target) {
    const keys = [...learned].filter(([, to]) => to === target).map(([key]) => key);
    keys.forEach((key) => learned.delete(key));
    return keys.length;
  }

  // The controls tied to `target`, as their keys.
  const boundTo = (target) => [...learned].filter(([, to]) => to === target).map(([key]) => key);

  // The target `message` is for, or null.
  function targetOf(message) {
    const own = learned.get(keyOf(message));
    if (own) return own;
    if (message.kind === 'program') return message.number < PAD_SLOTS ? `slot:${message.number + 1}` : null;
    if (message.kind === 'note') {
      const pad = message.number - FIRST_PAD;
      return pad >= 0 && pad < PAD_SLOTS ? `slot:${pad + 1}` : null;
    }
    return null;
  }

  const entries = () => Object.fromEntries(learned);

  return { bind, forget, boundTo, targetOf, entries };
}

// A press from a stream of messages. A note or a program change is one as it arrives; a
// control change is one as it crosses the middle on the way up, so a button that sends
// 127 going down and 0 coming up presses once.
export function createPresses() {
  const last = new Map();
  return function pressed(message) {
    if (message.kind !== 'cc') return true;
    const key = keyOf(message);
    const before = last.get(key) ?? 0;
    last.set(key, message.value);
    return before < 0.5 && message.value >= 0.5;
  };
}

// The connection. `onMessage(message)` is called for each message listened for, and
// `onDevices(names)` when the controllers plugged in change.
export function createMidi({ onMessage, onDevices, host = globalThis.navigator }) {
  const available = typeof host?.requestMIDIAccess === 'function';
  let access = null;
  // The request while the browser is asked, so that a second connect waits on the same
  // answer rather than opening the controllers twice and hearing each message twice.
  let asking = null;

  function listen() {
    const names = [];
    for (const input of access.inputs.values()) {
      names.push(input.name || 'controller');
      input.onmidimessage = (event) => {
        const message = readMidi(event.data);
        if (message) onMessage(message);
      };
    }
    onDevices(names);
  }

  // Asks the browser for the controllers, which may ask the visitor. Resolves to whether
  // it got them.
  async function connect() {
    if (!available) return false;
    if (access) return true;
    asking ??= (async () => {
      try {
        access = await host.requestMIDIAccess({ sysex: false });
      } catch {
        return false;
      }
      access.onstatechange = listen;
      listen();
      return true;
    })();
    const pending = asking;
    const ok = await pending;
    // Refused: a later connect asks again.
    if (!ok && asking === pending) asking = null;
    return ok;
  }

  // Whether the browser has already been told the page may use them, so that connecting
  // asks nothing.
  async function allowed() {
    try {
      return available && (await host.permissions.query({ name: 'midi' })).state === 'granted';
    } catch {
      return false;
    }
  }

  return { available, connect, allowed, get connected() { return !!access; } };
}
