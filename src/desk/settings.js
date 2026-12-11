// The desk's three columns of settings: the look; music and motion; shape and camera. Each
// is a tweakpane pane with every folder open, built from SETTINGS as the options panel
// builds its rows (src/ui/rows.js), so a setting looks and behaves the same in either. A
// change is sent to the output page, and the rows follow the values it publishes. Copy look
// and paste look sit at the top of the look column. The cover's made-up signal has nothing
// to do with a show, so its settings are left out.
import { Pane } from 'tweakpane';
import { SETTINGS, allowed, inUse } from '../settings.js';
import { bindSetting } from '../ui/rows.js';

// How long the copy button shows what happened, in ms.
const COPIED_MS = 2000;

// The options show the ridge's height, speed and depth among their basics, over everything.
// The desk has no such row, so each joins the folder it belongs to, at its head.
const JOINS = { peak: 'shape', speed: 'motion', rows: 'depth' };

const SETTING = new Map(SETTINGS.map((s) => [s.name, s]));
const namesOf = (keep) => SETTINGS.filter(keep).map((s) => s.name);
const folder = (title) => ({
  title,
  names: [...Object.keys(JOINS).filter((name) => JOINS[name] === title), ...namesOf((s) => s.folder === title)],
});

// Each column as its sections, in order: a section's `title` is its folder's, or null for
// rows at the top of the column, and `names` are its settings.
// The look's slots, one list each, and the objects, a count each.
const PARTS = namesOf((s) => s.group === 'look');
const OBJECTS = namesOf((s) => s.group === 'objects');
const COLUMNS = {
  look: [
    { title: null, names: namesOf((s) => s.group === 'basic' && !Object.hasOwn(JOINS, s.name)) },
    { title: 'look', names: PARTS },
    { title: 'objects', names: OBJECTS },
  ],
  musicAndMotion: ['music reactivity', 'motion'].map(folder),
  shapeAndCamera: ['shape', 'depth', 'camera', 'lens'].map(folder),
};
// The element each column's pane goes in.
const PANE_IN = { look: 'look-pane', musicAndMotion: 'motion-pane', shapeAndCamera: 'camera-pane' };

// The settings in each column, by name, in the order they are shown.
export function deskColumns() {
  return Object.fromEntries(Object.entries(COLUMNS).map(([column, sections]) => [column, sections.flatMap((s) => s.names)]));
}

// `link` is the channel to the output page. Returns `{ render(state, changed) }`. The panes
// are built when the page's values first arrive, since a row needs a value to show.
export function createSettings({ link }) {
  let built = null;
  return {
    render(state, changed) {
      if (!changed.has('values') || !state.values) return;
      built ??= build(link, state.values);
      built.refresh(state.values);
    },
  };
}

function build(link, values) {
  // Tweakpane writes into this copy; changes reach the page only as actions sent to it.
  const model = { ...values };
  // Set while the rows catch up with the page's values, so that does not echo back.
  let refreshing = false;

  // What a setting does shows as its label's tip, as the desk's other controls give theirs.
  function explain(row, text) {
    const label = row.querySelector('.tp-lblv_l');
    if (!label || !text) return;
    label.classList.add('explained');
    label.title = text;
  }
  // The desk's up and down keys step through the presets (keys.js), so no list here is
  // picked for them; a list's headings still cannot be chosen.
  function pickable(row, _name, headings = []) {
    const select = row.querySelector('select');
    if (!select) return;
    for (const n of headings) select.options[n].disabled = true;
  }
  const bind = (parent, s, index, only = null) => bindSetting(parent, model, s, {
    index,
    only,
    onChange: (name, value) => link.send('set', name, value),
    onPutBack: (name) => link.send('putBack', name),
    isRefreshing: () => refreshing,
    explain,
    pickable,
  });

  const panes = Object.fromEntries(Object.entries(PANE_IN).map(([column, id]) => [column, new Pane({ container: document.getElementById(id) })]));
  const look = copyAndPaste(panes.look, link);

  // Each setting's row and the pane or folder it is in, by name; folders by title.
  const rows = new Map();
  const folders = new Map();
  for (const [column, sections] of Object.entries(COLUMNS)) {
    for (const { title, names } of sections) {
      const parent = title ? panes[column].addFolder({ title, expanded: true }) : panes[column];
      if (title) folders.set(title, parent);
      for (const name of names) rows.set(name, { parent, binding: bind(parent, SETTING.get(name), undefined, allowed(model, name)) });
    }
  }
  // Builds the row for `name` again in its place, offering `only` (all its own choices if null).
  function rebind(name, only = null) {
    const { parent, binding } = rows.get(name);
    const index = parent.children.indexOf(binding);
    parent.remove(binding);
    rows.set(name, { parent, binding: bind(parent, SETTING.get(name), index, only) });
  }

  // In a scene each look list offers only what the scene takes, as the options do; `offered`
  // is what each was last built with, null for all of it. What is out of use is greyed, or
  // for objects left out.
  const offered = new Map(PARTS.map((name) => [name, allowed(model, name)]));
  function showLimits() {
    for (const name of PARTS) {
      const only = allowed(model, name);
      if (String(only) === String(offered.get(name))) continue;
      rebind(name, only);
      offered.set(name, only);
    }
    rows.get('backdrop').binding.disabled = !inUse(model, 'backdrop');
    let any = false;
    for (const name of OBJECTS) {
      const { binding } = rows.get(name);
      binding.hidden = !inUse(model, name);
      any ||= !binding.hidden;
    }
    folders.get('objects').hidden = !any;
  }

  // The palette the colours list was built for.
  let listed = model.palette;
  function refresh(next) {
    refreshing = true;
    try {
      Object.assign(model, next);
      if (model.palette !== listed) {
        rebind('colours');
        listed = model.palette;
      }
      showLimits();
      for (const pane of Object.values(panes)) pane.refresh();
    } finally {
      refreshing = false;
    }
    look.show();
  }

  return { refresh };
}

// Copy look and paste look, at the top of the look column's pane. The look as text is the
// page's, asked for over the link; it goes on the desk's clipboard and in the box, where
// another can be pasted over it and put on with enter. Returns `{ show() }`, which brings
// the box up to date unless something is being typed in it.
function copyAndPaste(pane, link) {
  const copy = pane.addButton({ title: 'copy look' });
  copy.element.title = 'copies this look as text, to keep or to send to someone';
  const written = { look: '' };
  const box = pane.addBinding(written, 'look', { label: 'paste look' });
  box.element.title = 'this look as text: copy it out, or paste another in and press enter';
  const field = box.element.querySelector('input');
  // Set while the box is given the page's text, so that does not go back as a paste.
  let putting = false;
  box.on('change', (event) => {
    if (!putting) link.send('pasteLook', event.value);
  });
  function put(text) {
    putting = true;
    written.look = text;
    box.refresh();
    putting = false;
  }
  // Asks for the look as it is now and shows it, unless the box is typed in meanwhile.
  async function ask() {
    const before = field.value;
    const text = await link.ask('copyLook');
    if (typeof text === 'string' && field.value === before) put(text);
  }

  let copied = null;
  copy.on('click', async () => {
    const text = await link.ask('copyLook');
    let said = 'could not copy: the output did not answer';
    if (typeof text === 'string') {
      put(text);
      try {
        await navigator.clipboard.writeText(text);
        said = 'look copied';
      } catch {
        said = 'could not copy: the look is in the box below';
      }
    }
    copy.title = said;
    clearTimeout(copied);
    copied = setTimeout(() => {
      copy.title = 'copy look';
    }, COPIED_MS);
  });

  // The camera moves without the values changing, so the text is brought up to date as the
  // box is entered and as it is left, and text being typed or pasted into it stays until it
  // is put on or the box is left.
  box.element.addEventListener('focusin', () => ask());
  box.element.addEventListener('focusout', () => ask());
  return {
    show() {
      if (!box.element.contains(document.activeElement)) ask();
    },
  };
}
