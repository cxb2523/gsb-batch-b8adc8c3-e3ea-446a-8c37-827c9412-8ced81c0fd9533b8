// What the control desk may ask the output page to do, and a check of each
// request's arguments, so a malformed message cannot reach the page's own
// functions with the wrong types. The page still checks setting names and values.
import { MOST_SLOTS } from '../bank.js';

const any = () => true;
const text = (x) => typeof x === 'string';
const flag = (x) => typeof x === 'boolean';
const seconds = (x) => typeof x === 'number' && Number.isFinite(x);
const slot = (x) => Number.isInteger(x) && x >= 1 && x <= MOST_SLOTS;
const object = (x) => typeof x === 'object' && x !== null;
const file = (x) => object(x) && text(x.name) && text(x.type) && seconds(x.lastModified) && x.bytes instanceof ArrayBuffer;
const files = (x) => Array.isArray(x) && x.every(file);

// A check of an argument list: no more arguments than checks, each one passing.
const args = (...checks) => (list) => list.length <= checks.length && checks.every((check, i) => check(list[i]));

// Desk action name -> check of its arguments. `copyLook`, `exportBank` and
// `midiConnect` are answered: their request carries an `id`, and the page
// replies `{ v, kind: 'answer', id, value }`.
export const ACTIONS_IN = {
  hello: args(),
  set: args(text, any),
  run: args(text),
  save: args(slot),
  rename: args(slot, text),
  remove: args(slot),
  keepNew: args(),
  copyLook: args(),
  pasteLook: args(text),
  exportBank: args(),
  importBank: args(text),
  lock: args(text, flag),
  flat: args(flag),
  wild: args(flag),
  auto: args(any),
  startSound: args(text, any),
  startOrStop: args(),
  stop: args(),
  seek: args(seconds),
  nextFile: args(),
  previousFile: args(),
  pickInput: args(text),
  playFiles: args(files),
  pause: args(),
  midiConnect: args(),
  midiLearn: args(text),
  midiForget: args(text),
  osc: args(any),
  toFront: args(),
  tap: args(),
  tapOff: args(),
  switch: args(text, flag),
  putBack: args(text),
  diagnostics: args(),
};

// A message from the desk as `{ name, args, id }`, or null if it is not a
// known action with arguments of the right types. Never throws.
export function readAction(message) {
  try {
    if (!object(message) || !text(message.name) || !Array.isArray(message.args)) return null;
    if (!Object.hasOwn(ACTIONS_IN, message.name)) return null;
    const { id } = message;
    if (id !== undefined && !text(id) && !seconds(id)) return null;
    if (!ACTIONS_IN[message.name](message.args)) return null;
    return { name: message.name, args: message.args, id };
  } catch {
    return null;
  }
}
