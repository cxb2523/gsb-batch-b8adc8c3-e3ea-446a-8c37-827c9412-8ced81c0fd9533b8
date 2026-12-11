// The desk's sound section: where the output page's sound comes from (this computer, the
// person's own files, a microphone or line in, or the test signal), how loud it is, stop
// and start, and for files back, a seek bar and next. All of it acts on the output page,
// which does the listening; the desk only shows what the page says.
import { toTransfer } from '../link/files.js';
import { clock } from '../ui/transport.js';

// The quietest level the meter shows, in dB below full scale; quieter reads as empty.
const METER_FLOOR_DB = -48;

const $ = (id) => document.getElementById(id);

// The way in that the page's name for its sound (`sound.source`) belongs to, or null for none.
export function routeOf(source) {
  if (typeof source !== 'string') return null;
  if (source.startsWith('computer audio')) return 'system';
  return { microphone: 'mic', files: 'files', 'test signal': 'test' }[source] ?? null;
}

// A level (linear, 0 to 1) as the share of the meter lit, on a scale of decibels, so that
// quiet sound still shows.
export function meterShare(level) {
  if (!(level > 0)) return 0;
  const db = 20 * Math.log10(level);
  return Math.min(1, Math.max(0, 1 - db / METER_FLOOR_DB));
}

// `link` sends the desk's actions to the output page. Returns `{ render(state, changed) }`.
export function createSound({ link }) {
  const picker = $('file-picker');
  const sources = [...document.querySelectorAll('#sources [data-route]')];
  const seek = $('seek-bar');

  for (const button of sources) {
    button.addEventListener('click', () => {
      const route = button.dataset.route;
      if (route === 'files') picker.click();
      else link.send('startSound', route, null);
    });
  }
  // The chosen files' bytes are moved across to the output page, which plays them.
  picker.addEventListener('change', async () => {
    const files = [...picker.files];
    // Emptied, so that picking the same files again counts as a change.
    picker.value = '';
    if (files.length === 0) return;
    const { list, transfer } = await toTransfer(files);
    link.post('playFiles', [list], transfer);
  });
  $('input-list').addEventListener('change', (event) => link.send('pickInput', event.target.value));
  $('start-stop').addEventListener('click', () => link.send('startOrStop'));
  $('file-back').addEventListener('click', () => link.send('previousFile'));
  $('file-next').addEventListener('click', () => link.send('nextFile'));

  // Set while the seek bar is held, so the file's own progress does not pull it back.
  let seeking = false;
  seek.addEventListener('pointerdown', () => (seeking = true));
  seek.addEventListener('input', () => {
    $('seek-at').textContent = clock(Number(seek.value));
    link.send('seek', Number(seek.value));
  });
  seek.addEventListener('change', () => {
    seeking = false;
    seek.blur();
  });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => (seeking = false));

  function showInputs(inputs) {
    const row = $('input-row');
    row.hidden = !inputs?.list?.length;
    if (row.hidden) return;
    const select = $('input-list');
    const wanted = inputs.list.map(({ id, label, loopback }) => `${id}\u0000${label}\u0000${loopback}`).join('\u0001');
    if (select.dataset.list !== wanted) {
      select.dataset.list = wanted;
      select.replaceChildren(...inputs.list.map(({ id, label, loopback }) => new Option(loopback ? `${label} (this computer)` : label, id)));
    }
    select.value = inputs.current ?? '';
  }

  function showProgress(progress) {
    $('seek-row').hidden = !progress;
    if (!progress || seeking) return;
    seek.max = String(progress.duration || 1);
    seek.disabled = !(progress.duration > 0);
    seek.value = String(progress.time);
    $('seek-at').textContent = clock(progress.time);
    $('seek-length').textContent = progress.duration > 0 ? clock(progress.duration) : '-:--';
  }

  return {
    render(state, changed) {
      if (!changed.has('sound') && !changed.has('view')) return;
      const sound = state.sound ?? {};
      const on = state.view === 'live' ? routeOf(sound.source) : null;
      for (const button of sources) button.setAttribute('aria-pressed', String(button.dataset.route === on));
      $('meter-level').style.width = `${(meterShare(sound.level) * 100).toFixed(1)}%`;
      $('start-stop').textContent = sound.status?.label || 'listen';
      // Files are bytes the desk handed over, so they do not come across a switch of mode.
      $('files-again').hidden = state.view !== 'waiting';
      $('file-back').hidden = !sound.files;
      $('file-next').hidden = !sound.files;
      showInputs(sound.inputs);
      showProgress(sound.files ? sound.progress : null);
    },
  };
}
