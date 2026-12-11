// The file chooser for the visitor's own music: the page's hidden file input, opened by a
// key or a button, handing on what was picked, arranged for playing.
import { picked } from '../audio/files.js';

const $ = (id) => document.getElementById(id);

// `onPicked(list)` is called with the picked files, arranged; an empty list when none of
// them is music.
export function createPicker({ onPicked }) {
  const input = $('picker');

  input.addEventListener('change', (event) => {
    const list = picked(event.target.files);
    // Emptied, so that picking the same files again counts as a change.
    event.target.value = '';
    onPicked(list);
  });

  function open() {
    input.click();
  }

  return { open };
}
