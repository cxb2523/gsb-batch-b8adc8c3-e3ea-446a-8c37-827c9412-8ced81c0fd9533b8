// OSC in: what a message asks of the page. The desktop app receives the messages and
// hands each over as an address and its arguments; this says what one means, and the
// page does it.
//
//   /pulsr/roll                    a look at random
//   /pulsr/back                    back one look
//   /pulsr/slot <n>                the bank's slot n (also /pulsr/slot/<n>, /next, /previous)
//   /pulsr/save <n>                keeps the look in slot n
//   /pulsr/preset <name>           a preset by name (also /pulsr/preset/next, /previous)
//   /pulsr/palette [<name>]        a palette by name, or the next one
//   /pulsr/colours [<name>]        the palette's colours by name, or the next
//   /pulsr/view/reset              the camera back to the front
//   /pulsr/blackout [0|1]          on, off, or the other of the two with no argument
//   /pulsr/freeze [0|1]
//   /pulsr/auto [0|1]
//   /pulsr/clear [0|1]             clear screen (/pulsr/performance, its old name, still works)
//   /pulsr/tap                     a tap of the tempo (also /pulsr/tap/off, back to the music's beat)
//   /pulsr/set/<setting> <value>   a setting to a value of its own
//   /pulsr/knob/<setting> <0..1>   a setting to a point along its range
//   /pulsr/look <text>             a whole look, as "copy look" writes it
//
// A button on a control surface sends 1 going down and 0 coming up; a 0 sent to an
// address that only does something (roll, a slot) is that button being let go, and does nothing.
import { ACTIONS, OLD_NAMES } from './targets.js';

const ROOT = '/pulsr/';
// The addresses that switch something on and off.
const SWITCHES = ['blackout', 'freeze', 'auto', 'clear'];
// The addresses that only do something, and the action each one is.
const PRESSES = {
  roll: 'roll', back: 'back', 'view/reset': 'view reset',
  'preset/next': 'preset next', 'preset/previous': 'preset previous',
  'slot/next': 'slot next', 'slot/previous': 'slot previous',
  tap: 'tap', 'tap/off': 'tap off',
};

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const slotOf = (value) => (isNumber(value) && Number.isInteger(value) && value >= 1 ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0);

// What the message asks for, or null where it asks for nothing known:
//   { run: target }             a target, as src/control/targets.js names them
//   { run: target, amount }     a setting to `amount` along its range
//   { switch: name, on }        `on` true or false, or undefined for the other of the two
//   { set: name, value }        a setting to a value, still to be checked against the setting
//   { save: n }                 the look into slot n
//   { look: text }              a whole look
export function routeOsc(address, args = []) {
  if (typeof address !== 'string' || !address.startsWith(ROOT)) return null;
  const given = address.slice(ROOT.length).replace(/\/+$/, '');
  const path = Object.hasOwn(OLD_NAMES, given) ? OLD_NAMES[given] : given;
  const [first] = args;
  const released = isNumber(first) && first === 0;

  if (SWITCHES.includes(path)) return { switch: path, on: isNumber(first) ? first >= 0.5 : typeof first === 'boolean' ? first : undefined };
  if (Object.hasOwn(PRESSES, path)) return released ? null : { run: `do:${PRESSES[path]}` };

  if (path === 'slot') return slotOf(first) ? { run: `slot:${slotOf(first)}` } : null;
  if (path.startsWith('slot/')) return !released && slotOf(path.slice(5)) ? { run: `slot:${slotOf(path.slice(5))}` } : null;
  if (path === 'save') return slotOf(first) ? { save: slotOf(first) } : null;

  if (path === 'preset' || path === 'palette' || path === 'colours') {
    if (typeof first === 'string') return { set: path, value: first };
    return Object.hasOwn(ACTIONS, path) && !released ? { run: `do:${path}` } : null;
  }
  if (path === 'look') return typeof first === 'string' ? { look: first } : null;
  if (path.startsWith('set/')) return first === undefined ? null : { set: path.slice(4), value: first };
  if (path.startsWith('knob/')) return isNumber(first) ? { run: `set:${path.slice(5)}`, amount: first } : null;
  return null;
}
