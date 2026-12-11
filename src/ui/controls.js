// The page's controls, made in one place: the introduction, the status line and its keys,
// the input menu, the seek bar, the poster's prompt, the diagnostics panel, the control
// list, the file chooser and the options. The page reaches its controls only through what this hands back,
// so a page that shows none of its own can be handed stand-ins of the same shape.
import { createIntro } from './intro.js';
import { createPoster } from './poster.js';
import { createStatus } from './status.js';
import { createInputs } from './inputs.js';
import { createTransport } from './transport.js';
import { createDiagnostics } from './diagnostics.js';
import { createControlList } from './list.js';
import { createPicker } from './picker.js';
import { createPanel } from './panel.js';

// The body's view (cover, intro, asking, live, stopped) and the classes that show or hide
// controls: `handled`, `files`, `options`, `dropping`, `clearing`, `sleeve`.
const page = {
  view: () => document.body.dataset.view,
  setView(view) {
    document.body.dataset.view = view;
  },
  flag(name, on) {
    document.body.classList.toggle(name, Boolean(on));
  },
  has: (name) => document.body.classList.contains(name),
};

// `where`, `offer` and `app` are what the introduction offers; `desktop` is whether this is
// the desktop app, and `version` the pulsr this is, both for the control list. `on` holds
// each control's callbacks, by control: `intro`, `status`, `inputs`, `transport`, `poster`,
// `diagnostics` (with the capture it checks), `list` and `picker`. They are made in this order, as some
// read the page as they are made. The options are made later, by `makePanel`, once the
// graphics are up.
export function createControls({ where, offer, app, desktop, version, on }) {
  const intro = createIntro({ where, offer, app, ...on.intro });
  const status = createStatus(on.status);
  const inputs = createInputs(on.inputs);
  const transport = createTransport(on.transport);
  createPoster(on.poster);
  const diagnostics = createDiagnostics(on.diagnostics);
  // The control list, a sheet that opens beside the options.
  const list = createControlList({ desktop, version, ...on.list });
  const picker = createPicker(on.picker);
  return { status, intro, inputs, transport, diagnostics, list, picker, page, makePanel: (args) => createPanel(args) };
}
