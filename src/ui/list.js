// The control list as a sheet down the left of the page, across from the options: the keys,
// what a controller does, and, in the desktop app, the OSC addresses and the settings they
// can name. It is built the first time it is opened. Its text can be selected, so an
// address can be copied out, and it can be printed: on paper the sheet is all there is.
import { listMarkup } from '../control/list.js';

// `desktop`: whether OSC is on offer. `where` resolves to a line on where messages are to
// be sent just now, asked for again each time the sheet is opened. `version` is the
// pulsr this is, for the foot of the list.
export function createControlList({ desktop, where, version }) {
  const sheet = document.createElement('section');
  sheet.id = 'list';
  sheet.hidden = true;
  sheet.setAttribute('aria-label', 'control list');
  document.body.append(sheet);
  let sending = null;

  function build() {
    // The heading stays in sight as the list scrolls, and with it the way out.
    sheet.innerHTML = listMarkup({ osc: desktop, version, buttons: ['print', 'close'] });
    sending = sheet.querySelector('.where');
    sheet.querySelector('[data-does="close"]').addEventListener('click', hide);
    sheet.querySelector('[data-does="print"]').addEventListener('click', async () => {
      await refresh();
      window.print();
    });
  }

  // Brings the line on where to send up to date.
  async function refresh() {
    if (sending) sending.textContent = await where();
  }
  function show() {
    if (!sheet.firstChild) build();
    sheet.hidden = false;
    sheet.scrollTop = 0;
    refresh();
  }
  function hide() {
    sheet.hidden = true;
  }
  const toggle = () => (sheet.hidden ? show() : hide());

  // The page printed any other way is the list too, open or not.
  window.addEventListener('beforeprint', () => {
    if (!sheet.firstChild) build();
    refresh();
  });

  return { show, hide, toggle, refresh };
}
