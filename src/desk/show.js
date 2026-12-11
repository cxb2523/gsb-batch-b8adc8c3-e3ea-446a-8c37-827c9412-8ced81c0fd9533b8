// The desk's show switches and auto: a random look and back, blackout, freeze, auto on and
// off, tap the tempo and hand the beat back to the music, with the tempo shown; then how
// auto changes the look, what a random look leaves alone, whether it keeps out of the 3D
// scenes, and whether it goes further. The choices and their words are the options'
// (src/ui/panel.js "random + auto"); everything acts on the output page.
import { LOCKS } from '../roll.js';
import { AUTO_EVERY, AUTO_MODES, AUTO_UNITS } from '../auto.js';

const $ = (id) => document.getElementById(id);

// What is said beside tap: the tapped tempo in beats a minute, or that the beat is the music's.
export function tempoText(tempo) {
  return tempo > 0 ? `${Math.round(tempo)} beats a minute, tapped` : 'beat from the music';
}

// A checkbox and its words, in a row of its own.
function tick(id, words, title) {
  const label = document.createElement('label');
  label.className = 'row';
  label.title = title;
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.id = id;
  label.append(box, ` ${words}`);
  return { label, box };
}

// `link` sends to the output page. Returns `{ render(state, changed) }`.
export function createShow({ link }) {
  $('show-roll').addEventListener('click', () => link.send('run', 'do:roll'));
  $('show-back').addEventListener('click', () => link.send('run', 'do:back'));
  $('show-blackout').addEventListener('click', () => link.send('run', 'do:blackout'));
  $('show-freeze').addEventListener('click', () => link.send('run', 'do:freeze'));
  $('show-auto').addEventListener('click', () => link.send('run', 'do:auto'));
  $('show-tap').addEventListener('click', () => link.send('tap'));
  $('show-tap-off').addEventListener('click', () => link.send('tapOff'));

  // How auto changes the look, sent whole whenever one part changes.
  const mode = $('auto-mode');
  const every = $('auto-every');
  const unit = $('auto-unit');
  mode.replaceChildren(...AUTO_MODES.map((choice) => new Option(choice, choice)));
  unit.replaceChildren(...AUTO_UNITS.map((choice) => new Option(choice, choice)));
  Object.assign(every, { min: AUTO_EVERY.min, max: AUTO_EVERY.max, step: AUTO_EVERY.step });
  const sendAuto = () => {
    const seconds = Math.round(Number(every.value));
    // A count left empty or below the least is not sent; the page keeps the one it has.
    link.send('auto', { mode: mode.value, unit: unit.value, ...(seconds >= AUTO_EVERY.min && { every: seconds }) });
  };
  for (const field of [mode, every, unit]) field.addEventListener('change', sendAuto);

  // What a random look leaves alone, one box for each lock.
  const locks = Object.keys(LOCKS).map((name) => {
    const { label, box } = tick(`lock-${name}`, `keep ${name}`, `a random look leaves the ${name} as ${name.endsWith('s') ? 'they are' : 'it is'}`);
    box.addEventListener('change', () => link.send('lock', name, box.checked));
    $('locks').append(label);
    return [name, box];
  });
  const flat = tick('roll-flat', 'no 3D worlds', 'random looks and auto mode keep out of the 3D scenes and the lines made for them, the heaviest to draw');
  const wild = tick('roll-wild', 'even more random', 'R rolls every shape, depth and camera slider and moves the camera: all but music reactivity');
  flat.box.addEventListener('change', () => link.send('flat', flat.box.checked));
  wild.box.addEventListener('change', () => link.send('wild', wild.box.checked));
  $('locks').after(flat.label, wild.label);

  const pressed = (id, on) => $(id).setAttribute('aria-pressed', String(Boolean(on)));

  return {
    render(state, changed) {
      if (changed.has('switches')) {
        pressed('show-blackout', state.switches?.blackout);
        pressed('show-freeze', state.switches?.freeze);
      }
      if (changed.has('control')) {
        const tempo = state.control?.tempo;
        $('show-tempo').textContent = tempoText(tempo);
        $('show-tap').setAttribute('aria-pressed', String(tempo > 0));
      }
      if (changed.has('rolling') && state.rolling) {
        const { auto = {}, locked = [] } = state.rolling;
        pressed('show-auto', auto.mode && auto.mode !== 'off');
        // A field being typed in keeps what is typed until it is left.
        if (document.activeElement !== mode) mode.value = auto.mode ?? 'off';
        if (document.activeElement !== every) every.value = String(auto.every ?? '');
        if (document.activeElement !== unit) unit.value = auto.unit ?? 'seconds';
        for (const [name, box] of locks) box.checked = locked.includes(name);
        flat.box.checked = Boolean(state.rolling.flat);
        wild.box.checked = Boolean(state.rolling.wild);
      }
    },
  };
}
