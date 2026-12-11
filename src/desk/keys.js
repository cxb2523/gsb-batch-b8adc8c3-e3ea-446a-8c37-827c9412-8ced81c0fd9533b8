// The desk's keys: the same table as the single window's (src/control/keys.js), so a key
// does the same thing in either. What a key does to the look is sent to the output page;
// what opens or shows something acts in the desk. Clear screen and full screen belong to
// the single window and do nothing here. Keys pressed while the projector has focus are
// passed on to the desk and go through `deskKeydown` too.
import { arrowsOwned, fieldOwns, keyAction } from '../control/keys.js';

// The desk records no takes and has no sheet view, so those keys mean nothing here. It is
// output mode, so shift+O goes back from it.
export const DESK_KEYS = { takes: false, inspect: false, output: true };
// How far shift and the left or right arrow move through a file, in seconds, as in the single window.
export const SEEK_STEP_S = 10;

// Key action -> the message it sends the output page, as [action name, ...arguments].
const SENT = {
  roll: ['run', 'do:roll'],
  back: ['run', 'do:back'],
  palette: ['run', 'do:palette'],
  colours: ['run', 'do:colours'],
  auto: ['run', 'do:auto'],
  blackout: ['run', 'do:blackout'],
  freeze: ['run', 'do:freeze'],
  'view reset': ['run', 'do:view reset'],
  'slot previous': ['run', 'do:slot previous'],
  'slot next': ['run', 'do:slot next'],
  tap: ['tap'],
  'tap off': ['tapOff'],
  pause: ['pause'],
  'start or stop': ['startOrStop'],
  'next file': ['nextFile'],
  'previous file': ['previousFile'],
  diagnostics: ['diagnostics'],
};

// Key action -> the desk's own hook that it calls.
const HOOKS = {
  options: 'options',
  'open files': 'openFiles',
  input: 'input',
  'output mode': 'single',
};

// Does what the key action `action` (a name from keyAction) means in the desk. `desk` is
// `{ send(name, ...args), options(), openFiles(), input(), single() }`: `send` goes to the
// output page, `options` brings the look's column forward, `openFiles` opens the desk's file
// chooser, `input` its list of inputs and `single` goes back to the single window. Returns whether the key did anything.
export function deskKey(action, desk) {
  if (typeof action !== 'string') return false;
  const [name, number] = action.split(':');
  if (number !== undefined) {
    const n = Number(number);
    if (name === 'slot') desk.send('run', `slot:${n}`);
    else if (name === 'keep') desk.send('save', n);
    else if (name === 'step') desk.send('run', n < 0 ? 'do:preset previous' : 'do:preset next');
    else return false;
    return true;
  }
  if (Object.hasOwn(SENT, action)) {
    desk.send(...SENT[action]);
    return true;
  }
  if (Object.hasOwn(HOOKS, action)) {
    desk[HOOKS[action]]?.();
    return true;
  }
  return false;
}

// Handles a key press in the desk, or one passed on from the projector: `press` has a
// keydown event's `key`, `code`, `shiftKey`, `metaKey`, `ctrlKey`, `altKey`, `repeat` and,
// from the desk itself, `target`. `desk` is deskKey's, with `escape()`, which closes what
// the desk has open, and `seekBy(seconds)`, which moves through a file. Returns whether the
// key was the desk's, so that the caller can stop its default.
export function deskKeydown(press, desk) {
  // Shortcuts with a modifier are the app's and the system's.
  if (press.metaKey || press.ctrlKey || press.altKey) return false;
  // A key held down acts once.
  if (press.repeat) return false;
  // Letters typed into a field, a pad being renamed among them, are the field's.
  if (fieldOwns(press.target)) return false;
  const key = String(press.key);
  if (key === 'Escape') {
    desk.escape?.();
    return true;
  }
  // The arrows of a focused list, menu or slider move it, as in the single window.
  if (key.startsWith('Arrow') && arrowsOwned(press.target)) return false;
  if (press.shiftKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    desk.seekBy?.(key === 'ArrowLeft' ? -SEEK_STEP_S : SEEK_STEP_S);
    return true;
  }
  return deskKey(keyAction(press, DESK_KEYS), desk);
}
