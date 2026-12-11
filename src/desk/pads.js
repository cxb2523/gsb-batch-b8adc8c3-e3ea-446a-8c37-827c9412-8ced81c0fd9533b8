// The desk's bank: the bank's slots as pads, sixteen to a page, as a controller's pads are
// laid out. A press on a pad puts its look on, a press with shift keeps the look that is on
// there, and a double press names it, typed in place. The pad that is on is lit, and an
// empty pad is grey. Below the pads: keep as new, empty the slot that is on, and the bank
// to and from a file.
import { MOST_SLOTS } from '../bank.js';

export const PADS_A_PAGE = 16;
export const PAD_PAGES = Math.ceil(MOST_SLOTS / PADS_A_PAGE);
// The longest a bank's file may be, in bytes, as the output page takes it.
const MOST_BANK_BYTES = 1 << 20;
// The name a saved bank's file is given, as the single window gives it.
const BANK_FILE = 'pulsr-bank.json';

const $ = (id) => document.getElementById(id);

// What a click on a pad does: 'load' its slot, 'keep' the look that is on there (with shift),
// or null. `detail` is the click's count: the second click of a double click, which goes on
// to name the pad, does nothing, so the slot is put on once. A click inside a name being
// typed (`inName`) only places the caret.
export function padClick({ detail = 1, shiftKey = false, inName = false } = {}) {
  if (inName || detail > 1) return null;
  return shiftKey ? 'keep' : 'load';
}

// The page, from 0, that slot `slot` (from 1) is on.
export function padPage(slot) {
  const n = Math.min(MOST_SLOTS, Math.max(1, Math.round(slot) || 1));
  return Math.floor((n - 1) / PADS_A_PAGE);
}

// The sixteen pads of page `page`, each `{ slot, name, filled, on }`, from the bank's
// `slots` (indexed by slot - 1, an empty slot null, as the bank gives them) and `on`, the
// slot that is on (0 for none).
export function padsOn(page, slots = [], on = 0) {
  const first = Math.min(PAD_PAGES - 1, Math.max(0, Math.floor(page) || 0)) * PADS_A_PAGE + 1;
  return Array.from({ length: PADS_A_PAGE }, (_, i) => {
    const slot = first + i;
    const kept = Array.isArray(slots) ? slots[slot - 1] : null;
    const filled = Boolean(kept);
    return { slot, name: filled ? String(kept.name ?? '') : '', filled, on: filled && slot === on };
  });
}

// `link` sends to the output page and asks it; `prefs` keeps the page shown.
export function createPads({ link, prefs }) {
  const grid = $('pads');
  // A button for each page, named by the slots on it.
  const pages = Array.from({ length: PAD_PAGES }, (_, n) => {
    const button = document.createElement('button');
    const first = n * PADS_A_PAGE + 1;
    const last = Math.min(MOST_SLOTS, first + PADS_A_PAGE - 1);
    button.dataset.page = String(n);
    button.textContent = `${first}–${last}`;
    button.title = `slots ${first} to ${last}`;
    $('pad-pages').append(button);
    return button;
  });
  const picker = $('bank-picker');
  let page = Math.min(PAD_PAGES - 1, Math.max(0, Number(prefs.read().page) || 0));
  // What was last shown, to show again on a change of page.
  let bank = { slots: [], on: 0 };
  // The slot whose name is being typed, 0 for none: the pads are not redrawn meanwhile.
  let naming = 0;

  // One element per pad, made once and filled in as the bank changes.
  const pads = Array.from({ length: PADS_A_PAGE }, () => {
    const pad = document.createElement('div');
    pad.className = 'pad';
    pad.setAttribute('role', 'button');
    pad.tabIndex = 0;
    const number = document.createElement('span');
    number.className = 'pad-slot';
    const name = document.createElement('span');
    name.className = 'pad-name';
    pad.append(number, name);
    grid.append(pad);
    return pad;
  });

  const slotOf = (pad) => Number(pad.dataset.slot);

  function press(pad, does) {
    const slot = slotOf(pad);
    if (does === 'keep') link.send('save', slot);
    else if (does === 'load') link.send('run', `slot:${slot}`);
  }

  // Names the pad's slot in place. Enter or leaving the pad keeps the name; Esc leaves it as it was.
  function rename(pad) {
    if (pad.dataset.filled !== 'true') return;
    const name = pad.querySelector('.pad-name');
    const before = name.textContent;
    naming = slotOf(pad);
    name.contentEditable = 'plaintext-only';
    name.focus();
    getSelection()?.selectAllChildren(name);
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const typed = name.textContent.trim();
      name.removeAttribute('contenteditable');
      if (keep && typed && typed !== before) {
        link.send('rename', naming, typed);
        // Shown at once, before the output page says so, which can take a moment while it builds a look.
        bank = { ...bank, slots: bank.slots.map((kept, i) => (kept && i === naming - 1 ? { ...kept, name: typed } : kept)) };
      } else name.textContent = before;
      naming = 0;
      name.removeEventListener('keydown', key);
      show();
    };
    const key = (event) => {
      // These end the naming and go no further: Esc would otherwise close what the desk has open.
      if (event.key === 'Enter' || event.key === 'Escape') event.stopPropagation();
      if (event.key === 'Enter') {
        event.preventDefault();
        finish(true);
        pad.focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
        pad.focus();
      }
    };
    name.addEventListener('keydown', key);
    name.addEventListener('blur', () => finish(true), { once: true });
  }

  for (const pad of pads) {
    pad.addEventListener('click', (event) => {
      press(pad, padClick({ detail: event.detail, shiftKey: event.shiftKey, inName: Boolean(event.target.closest('[contenteditable]')) }));
    });
    pad.addEventListener('dblclick', (event) => {
      if (event.shiftKey || event.target.closest('[contenteditable]')) return;
      rename(pad);
    });
    // Enter and space press a focused pad, as they would a button.
    pad.addEventListener('keydown', (event) => {
      if (event.target !== pad || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      press(pad, padClick({ shiftKey: event.shiftKey }));
    });
  }

  for (const button of pages) {
    button.addEventListener('click', () => {
      page = Number(button.dataset.page);
      prefs.write({ page });
      show();
    });
  }

  $('keep-new').addEventListener('click', () => link.send('keepNew'));
  $('empty-slot').addEventListener('click', () => {
    if (bank.on) link.send('remove', bank.on);
  });
  $('export-bank').addEventListener('click', async () => {
    const text = await link.ask('exportBank');
    if (typeof text !== 'string') return;
    const file = document.createElement('a');
    file.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    file.download = BANK_FILE;
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 1000);
  });
  $('import-bank').addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    // Emptied, so that picking the same file again counts as a change.
    picker.value = '';
    if (!file) return;
    // Too big to be a bank: the output page would refuse it, and says so for anything it cannot read.
    link.send('importBank', file.size <= MOST_BANK_BYTES ? await file.text() : '');
  });

  function show() {
    for (const button of pages) button.setAttribute('aria-pressed', String(Number(button.dataset.page) === page));
    if (naming) return;
    const shown = padsOn(page, bank.slots, bank.on);
    pads.forEach((pad, i) => {
      const { slot, name, filled, on } = shown[i];
      pad.dataset.slot = String(slot);
      pad.dataset.filled = String(filled);
      pad.classList.toggle('on', on);
      pad.querySelector('.pad-slot').textContent = String(slot);
      pad.querySelector('.pad-name').textContent = name;
      pad.title = filled
        ? `slot ${slot}: press to put it on, shift to keep this look here instead, twice to name it`
        : `slot ${slot}, empty: shift and press to keep this look here`;
    });
    const filledOn = Boolean(bank.slots?.[bank.on - 1]);
    $('empty-slot').disabled = !filledOn;
    $('empty-slot').title = filledOn ? `empties slot ${bank.on}, the one that is on` : 'empties the slot that is on: none is';
  }
  show();

  return {
    render(state, changed) {
      if (!changed.has('bank')) return;
      const next = state.bank ?? { slots: [], on: 0 };
      // A slot put on from elsewhere, on another page, brings its page forward.
      if (next.on && next.on !== bank.on && padPage(next.on) !== page) {
        page = padPage(next.on);
        prefs.write({ page });
      }
      bank = { slots: Array.isArray(next.slots) ? next.slots : [], on: Number(next.on) || 0 };
      show();
    },
  };
}
