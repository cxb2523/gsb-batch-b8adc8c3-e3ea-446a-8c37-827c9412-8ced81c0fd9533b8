// The line along the foot of the desk: what the output page's status line would say (what
// is playing, a passing hint, a standing line), and the app's own notices, such as a size
// Syphon would not take.

// How long an app notice stays on the line, in ms.
const NOTICE_SHOWN_MS = 20000;

const $ = (id) => document.getElementById(id);

// What the line says before the output page has said anything, by its view.
const QUIET = { waiting: 'No sound chosen yet', live: 'Listening', stopped: 'Not listening' };

// The line's words, from the output page's state and the app's latest notice ('' for none).
export function noticeLine(state, notice = '', connected = true) {
  if (!connected) return ['Not connected to the output page', notice].filter(Boolean).join(' · ');
  const sound = state.sound ?? {};
  const said = sound.status?.text || QUIET[state.view] || '';
  return [said, sound.hint, sound.standing, notice].filter(Boolean).join(' · ');
}

// Returns `{ render(state, changed), notice(text), connected(yes) }`.
export function createNotices() {
  const line = $('notices');
  let state = {};
  let notice = '';
  let connected = false;
  let timer = null;
  const show = () => {
    line.textContent = noticeLine(state, notice, connected);
  };
  show();
  return {
    render(next, changed) {
      state = next;
      if (changed.has('sound') || changed.has('view')) show();
    },
    // A notice from the app, shown once, until a newer one or for NOTICE_SHOWN_MS, or
    // for as long as the desk is open when it is `lasting`.
    notice(text, { lasting = false } = {}) {
      notice = text;
      clearTimeout(timer);
      if (!lasting) {
        timer = setTimeout(() => {
          notice = '';
          show();
        }, NOTICE_SHOWN_MS);
      }
      show();
    },
    connected(yes) {
      connected = yes;
      show();
    },
  };
}
