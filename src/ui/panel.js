// The control panel, top right: the basic settings and two buttons, with everything else
// folded away under `more`. One button copies the look as text, and a box under it holds
// that text, to copy out or to paste another look over. Three more folders are for keeping
// and clear screen: the bank of kept looks, what a random look leaves alone and how often
// the look changes by itself, and what a controller or a control surface is tied to.
import { Pane } from 'tweakpane';
import { SETTINGS, allowed, inUse } from '../settings.js';
import { LOCKS } from '../roll.js';
import { AUTO_EVERY, AUTO_MODES, AUTO_UNITS } from '../auto.js';
import { targets } from '../control/targets.js';
import { bindSetting } from './rows.js';

const FOLDERS = ['music reactivity', 'motion', 'shape', 'depth', 'camera', 'lens'];
// How long the copy button shows what happened, in ms.
const COPIED_MS = 2000;
const COLOURS = SETTINGS.find((s) => s.name === 'colours');

export function createPanel({ values, onChange, onPutBack, onResetView, onCopyLook, onWild, lookText, onPasteLook, bank, rolling: rolled, control }) {
  const container = document.createElement('div');
  container.id = 'controls';
  document.body.append(container);
  const pane = new Pane({ container });
  // Tweakpane writes into this copy; changes reach the page only through onChange.
  const model = { ...values };
  // Set while the panel catches up with `values`, so that does not echo back.
  let refreshing = false;

  // One bubble for the whole panel, shown beside the label the pointer is on.
  const bubble = document.createElement('div');
  bubble.id = 'help';
  bubble.setAttribute('role', 'tooltip');
  bubble.hidden = true;
  document.body.append(bubble);

  // Hovering the label of `row` says what its setting does; the label takes a help cursor.
  function explain(row, text) {
    const label = row.querySelector('.tp-lblv_l');
    if (!label) return;
    label.classList.add('explained');
    label.addEventListener('pointerenter', () => {
      const at = label.getBoundingClientRect();
      bubble.textContent = text;
      bubble.style.top = `${at.top + at.height / 2}px`;
      bubble.style.right = `${window.innerWidth - container.getBoundingClientRect().left + 8}px`;
      bubble.hidden = false;
    });
    label.addEventListener('pointerleave', () => { bubble.hidden = true; });
  }

  // The list that the up and down keys step through: the one last picked, by its name. A
  // list is picked by a press anywhere on its row, its name included, which opens
  // nothing, or by a choice made in it. Lists are built again as the look changes, so
  // the one picked is known by name and not by its element.
  let picked = 'preset';
  const rowOf = (name) => [...container.querySelectorAll('[data-list]')].find((row) => row.dataset.list === name) ?? null;
  function pick(name) {
    rowOf(picked)?.classList.remove('picked');
    picked = name;
    rowOf(picked)?.classList.add('picked');
  }
  // Makes the list in `row`, if it holds one, one that can be picked, under the name
  // `name`. The choices numbered in `headings` are headings, and cannot be chosen.
  function pickable(row, name, headings = []) {
    const select = row.querySelector('select');
    if (!select) return;
    for (const n of headings) select.options[n].disabled = true;
    row.dataset.list = name;
    row.classList.toggle('picked', name === picked);
    row.addEventListener('pointerdown', () => pick(name));
    select.addEventListener('focus', () => pick(name));
    select.addEventListener('change', () => pick(name));
  }
  // Moves the picked list `by` choices on, past any heading and round at either end, as
  // if the choice had been made in it. Gives whether there was a list to move.
  function step(by) {
    const select = rowOf(picked)?.querySelector('select');
    if (!select || select.disabled) return false;
    const { options } = select;
    let n = select.selectedIndex;
    for (let tried = 0; tried < options.length; tried++) {
      n = (n + by + options.length) % options.length;
      if (!options[n].disabled) break;
    }
    if (options[n].disabled || n === select.selectedIndex) return true;
    select.selectedIndex = n;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  // `only`, if given, is the choices to offer in place of the setting's own.
  const bind = (parent, s, index, only = null) => bindSetting(parent, model, s, {
    index, only, onChange, onPutBack, isRefreshing: () => refreshing, explain, pickable,
  });

  const basics = SETTINGS.filter((s) => s.group === 'basic');
  const bindings = new Map(basics.map((s) => [s.name, bind(pane, s)]));
  // What a look is put together from, one list per slot. In a scene each list offers only
  // what the scene takes; `offered` is what each was last built with, null for all of it.
  const look = pane.addFolder({ title: 'look', expanded: true });
  const parts = SETTINGS.filter((x) => x.group === 'look');
  const offered = new Map(parts.map((s) => [s.name, allowed(model, s.name)]));
  const lookBindings = new Map(parts.map((s) => [s.name, bind(look, s, undefined, offered.get(s.name))]));
  // How many of each thing are in the scene: only those it takes are offered.
  const objectsFolder = look.addFolder({ title: 'objects', expanded: false });
  const objectBindings = new Map(SETTINGS.filter((x) => x.group === 'objects').map((s) => [s.name, bind(objectsFolder, s)]));
  // A list whose choices the scene has changed is built again with only those; what is out
  // of use is greyed, or for objects left out.
  function showLimits() {
    parts.forEach((s, i) => {
      const only = allowed(model, s.name);
      if (String(only) !== String(offered.get(s.name))) {
        look.remove(lookBindings.get(s.name));
        lookBindings.set(s.name, bind(look, s, i, only));
        offered.set(s.name, only);
      }
    });
    lookBindings.get('backdrop').disabled = !inUse(model, 'backdrop');
    let any = false;
    for (const [name, binding] of objectBindings) {
      binding.hidden = !inUse(model, name);
      any ||= !binding.hidden;
    }
    objectsFolder.hidden = !any;
  }
  showLimits();
  // Not part of a look: how far the R key's roll of a random one goes, and whether it
  // keeps out of the scenes.
  const rolling = { wild: false, flat: rolled.flat };
  const wilder = pane.addBinding(rolling, 'wild', { label: 'even more random' }).on('change', (event) => onWild(event.value));
  explain(wilder.element, 'R rolls every shape, depth and camera slider and moves the camera: all but music reactivity');
  const flatter = pane.addBinding(rolling, 'flat', { label: 'no 3D worlds' }).on('change', (event) => rolled.onFlat(event.value));
  explain(flatter.element, 'random looks and auto mode keep out of the 3D scenes and the lines made for them, the heaviest to draw');

  // ---- the bank: the looks kept, by slot ----
  const banked = { slot: 0, name: '' };
  const bankFolder = pane.addFolder({ title: 'bank', expanded: false });
  // The bank's slots as last shown, the empty ones null.
  let slots = [];
  let slotList = null;
  function listSlots() {
    if (slotList) bankFolder.remove(slotList);
    const options = [
      { text: slots.some(Boolean) ? 'pick a look' : 'nothing kept yet', value: 0 },
      ...slots.flatMap((kept, i) => (kept ? [{ text: `${i + 1} · ${kept.name}`, value: i + 1 }] : [])),
    ];
    slotList = bankFolder.addBinding(banked, 'slot', { label: 'slot', options, index: 0 }).on('change', (event) => {
      // Putting a look on shows the bank again, which rebuilds this list: not from inside its own change.
      if (!refreshing && event.value) queueMicrotask(() => bank.onLoad(event.value));
    });
    // The first choice only says what the list is for.
    pickable(slotList.element, 'bank slot', [0]);
    explain(slotList.element, 'the looks you have kept. picking one puts it on. keys 1 to 0 put on the first ten, and shift with the key keeps the current look in that slot. the left and right arrows go back and forward through them');
  }
  listSlots();
  // The slot a name is being typed for, while the name field has focus: a look put on
  // meanwhile neither takes the name nor wipes it.
  let renaming = 0;
  const naming = bankFolder.addBinding(banked, 'name', { label: 'name' }).on('change', (event) => {
    const slot = renaming || banked.slot;
    if (!refreshing && slot) bank.onRename(slot, event.value);
  });
  explain(naming.element, 'what the picked slot is called: type another name and press enter');
  naming.element.addEventListener('focusin', () => { renaming = banked.slot; });
  // Left, the field shows the name of the slot that is picked now.
  naming.element.addEventListener('focusout', () => {
    renaming = 0;
    const was = refreshing;
    refreshing = true;
    banked.name = slots[banked.slot - 1]?.name ?? '';
    naming.refresh();
    refreshing = was;
  });
  bankFolder.addButton({ title: 'keep as new' }).on('click', () => bank.onNew()).element.title = 'keeps the current look in the first empty slot';
  const over = bankFolder.addButton({ title: 'keep over this slot' }).on('click', () => banked.slot && bank.onSave(banked.slot));
  over.element.title = 'replaces the picked slot’s look with the current one';
  const drop = bankFolder.addButton({ title: 'empty this slot' }).on('click', () => banked.slot && bank.onRemove(banked.slot));
  bankFolder.addButton({ title: 'export bank' }).on('click', () => bank.onExport()).element.title = 'saves the whole bank as a file, to keep or to open in another pulsr';
  bankFolder.addButton({ title: 'import bank' }).on('click', () => bank.onImport()).element.title = 'adds the looks from a bank file to this bank';

  // Shows the bank's `slots`, with slot `on` (0 for none) as the one picked.
  function showBank(next, on) {
    const was = refreshing;
    refreshing = true;
    slots = next;
    banked.slot = slots[on - 1] ? on : 0;
    if (!renaming) banked.name = slots[banked.slot - 1]?.name ?? '';
    listSlots();
    naming.disabled = over.disabled = drop.disabled = !banked.slot;
    naming.refresh();
    refreshing = was;
  }

  // ---- what a random look leaves alone, and looks that change by themselves ----
  const rollFolder = pane.addFolder({ title: 'random + auto', expanded: false });
  const keeping = Object.fromEntries(Object.keys(LOCKS).map((name) => [name, rolled.locked.includes(name)]));
  for (const name of Object.keys(LOCKS)) {
    const lock = rollFolder.addBinding(keeping, name, { label: `keep ${name}` }).on('change', (event) => rolled.onLock(name, event.value));
    explain(lock.element, `a random look leaves the ${name} as ${name.endsWith('s') ? 'they are' : 'it is'}`);
  }
  const auto = { ...rolled.auto };
  const list = (choices) => choices.map((c) => ({ text: c, value: c }));
  const autoRows = [
    [rollFolder.addBinding(auto, 'mode', { label: 'auto', options: list(AUTO_MODES) }), 'changes the look by itself: to a random one, or to the bank’s next slot. the A key turns it on and off'],
    [rollFolder.addBinding(auto, 'every', { label: 'every', ...AUTO_EVERY }), 'how long each look stays'],
    [rollFolder.addBinding(auto, 'unit', { label: 'counted in', options: list(AUTO_UNITS) }), 'seconds, or beats as pulsr hears them (kicks, mostly) or as they are tapped with M. nothing is counted in silence'],
  ];
  for (const [row, help] of autoRows) {
    row.on('change', () => { if (!refreshing) rolled.onAuto({ ...auto }); });
    explain(row.element, help);
  }
  pickable(autoRows[0][0].element, 'auto mode');
  pickable(autoRows[2][0].element, 'auto unit');
  function showAuto(next) {
    const was = refreshing;
    refreshing = true;
    Object.assign(auto, next);
    for (const [row] of autoRows) row.refresh();
    refreshing = was;
  }

  // ---- performing, and control from outside ----
  const controlFolder = pane.addFolder({ title: 'control', expanded: false });
  const press = (title, hint, onPress) => {
    const button = controlFolder.addButton({ title }).on('click', onPress);
    button.element.title = hint;
    return button;
  };
  if (control.onPortrait) press('portrait', 'draws the picture at 1080 × 1920 for a phone video, and shades where a video app puts its buttons. shift+C', () => control.onPortrait());
  if (control.onTake) press('record a take', 'arms a recording: the next sound file opened or dropped is recorded from its start to its end, then saved. the C key, again to cancel', () => control.onTake());
  press('clear screen', 'fills the screen and keeps everything else off the picture. shift+F, and esc to leave', () => control.onClear());
  // The buttons that switch something show whether it is on.
  const switches = {
    blackout: press('blackout', 'fades the picture to black and back. the X key', () => control.onBlackout()),
    freeze: press('freeze', 'holds the picture still, and lets it go. the Z key', () => control.onFreeze()),
  };
  const showSwitches = (on) => {
    for (const [name, button] of Object.entries(switches)) button.element.querySelector('button')?.setAttribute('aria-pressed', String(!!on[name]));
  };
  showSwitches({});
  const connect = press('connect midi', 'listens to a midi controller: its pads put on the bank’s slots, and anything else can be tied below', async () => {
    connect.title = await control.onConnect();
  });
  const all = targets();
  const tying = { target: all[0].target };
  const tied = controlFolder.addBinding(tying, 'target', { label: 'tie', options: all.map((t) => ({ text: t.label, value: t.target })) });
  pickable(tied.element, 'tie');
  explain(tied.element, 'what to tie a pad, a key or a knob to: pick it here, press learn, then move the control');
  const learn = press('learn', 'the next pad, key or knob you move is tied to what is picked above', async () => {
    learn.title = await control.onLearn(tying.target);
  });
  press('forget', 'unties every control from what is picked above', () => { learn.title = control.onForget(tying.target); });
  explain(controlFolder.addBinding(control.heard, 'midi', { label: 'midi', readonly: true, interval: 250 }).element, 'the last thing a controller sent, and what it did');
  if (control.desktop) {
    const osc = { ...control.osc };
    const oscRows = [
      [controlFolder.addBinding(osc, 'on', { label: 'osc in' }), 'listens for osc messages from a control surface or other software on this network, such as /pulsr/roll or /pulsr/slot 3'],
      [controlFolder.addBinding(osc, 'port', { label: 'osc port', min: 1024, max: 65535, step: 1, format: (n) => String(Math.round(n)) }), 'the port to listen on: set whatever sends to the same one'],
    ];
    for (const [row, help] of oscRows) {
      row.on('change', (event) => { if (event.last !== false) control.onOsc({ ...osc }); });
      explain(row.element, help);
    }
    explain(controlFolder.addBinding(control.heard, 'osc', { label: 'osc', readonly: true, interval: 250 }).element, 'whether osc is listening, and the last message that arrived');
  }
  press('control list', 'every key, what a controller does untied, and every osc address, in a list beside the options', () => control.onList());
  if (control.onOutput) press('output mode', 'sends the picture to other software, through Syphon on a Mac and Spout on Windows, and opens a desk with the controls and a preview in place of this window', () => control.onOutput());
  // What the midi and learn buttons say.
  const showMidi = (text) => { connect.title = text; };
  const showLearn = (text) => { learn.title = text; };

  // The palette the colours list was built for.
  let listed = model.palette;
  const reset = pane.addButton({ title: 'reset view' }).on('click', () => onResetView());
  reset.element.title = 'puts the camera back at the front view';
  // `onCopyLook` resolves to a few words on how it went, shown on the button for a moment.
  const copy = pane.addButton({ title: 'copy look' });
  copy.element.title = 'copies this look as text, to keep or to send to someone';
  let copied = null;
  copy.on('click', async () => {
    copy.title = (await onCopyLook()) || 'copy look';
    clearTimeout(copied);
    copied = setTimeout(() => { copy.title = 'copy look'; }, COPIED_MS);
  });
  // The look as text. Typing or pasting another over it and pressing enter puts that one on.
  const written = { look: '' };
  const box = pane.addBinding(written, 'look', { label: 'paste look' }).on('change', (event) => {
    if (!refreshing) onPasteLook(event.value);
  });
  explain(box.element, 'this look as text: copy it out, or paste another in and press enter');
  // The camera moves without the panel hearing of it, so the text is brought up to date as
  // the box is entered, and as it is left, since it is not changed while it is in use.
  box.element.addEventListener('focusin', () => showLook());
  box.element.addEventListener('focusout', () => showLook());
  function showLook() {
    if (written.look === lookText()) return;
    const was = refreshing;
    refreshing = true;
    written.look = lookText();
    box.refresh();
    refreshing = was;
  }

  const more = pane.addFolder({ title: 'more', expanded: false });
  for (const title of FOLDERS) {
    const folder = more.addFolder({ title, expanded: false });
    for (const s of SETTINGS.filter((x) => x.folder === title)) bind(folder, s);
  }

  // Shows `values` as they are now; the colours list follows the palette.
  function refresh() {
    refreshing = true;
    try {
      Object.assign(model, values);
      // Text being typed or pasted into the box stays until it is put on or the box is left.
      if (!box.element.contains(document.activeElement)) written.look = lookText();
      if (model.palette !== listed) {
        pane.remove(bindings.get('colours'));
        bindings.set('colours', bind(pane, COLOURS, basics.indexOf(COLOURS)));
        listed = model.palette;
      }
      showLimits();
      pane.refresh();
    } finally {
      refreshing = false;
    }
  }

  const show = () => {
    container.hidden = false;
    showLook();
  };
  const hide = () => {
    container.hidden = true;
    bubble.hidden = true;
  };
  const toggle = () => {
    container.hidden = !container.hidden;
    showLook();
  };

  hide();
  return { show, hide, toggle, refresh, step, showBank, showAuto, showMidi, showLearn, showSwitches };
}
