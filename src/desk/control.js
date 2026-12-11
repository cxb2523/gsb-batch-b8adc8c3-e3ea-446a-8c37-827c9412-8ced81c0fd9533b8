// The desk's control from outside: a MIDI controller (connect, the last thing it sent, and
// learn and forget to tie a pad, key or knob to what is picked), OSC from a control surface
// or other software (on, its port, the last message and where to send), the printable
// control list, and the diagnostics. The controller and the network are heard by the
// output page; the desk shows what the page says and sends it the changes.
import { targets } from '../control/targets.js';
import { createControlList } from '../ui/list.js';

// The ports OSC may listen on, as the options offer them.
const OSC_PORTS = { least: 1024, most: 65535 };

const $ = (id) => document.getElementById(id);

// Where OSC messages are to be sent just now, from the page's OSC setup ({ on, port, why })
// and the addresses this computer has on its networks.
export function oscWhere(osc, addresses = []) {
  if (!osc?.on) return 'OSC is off.';
  if (osc.why) return `OSC could not listen on port ${osc.port}: ${osc.why}.`;
  const away = addresses.length > 0 ? `to ${addresses.join(' or ')} from another device, or ` : '';
  return `Listening on port ${osc.port}. Send ${away}to 127.0.0.1 from this computer.`;
}

// `link` sends to the output page and asks it; `desktop` is the app's, for this computer's
// addresses. Returns `{ render(state, changed), list }`, `list` being the control list's sheet.
export function createControl({ link, desktop }) {
  const addresses = async () => (await desktop?.addresses?.()) ?? [];
  const where = async () => oscWhere(link.state.control?.osc, await addresses());

  // The version is put in by the build, for the foot of the list.
  const version = typeof __PULSR_VERSION__ === 'string' ? __PULSR_VERSION__ : '';
  const list = createControlList({ desktop: true, where, version });

  const tie = $('midi-tie');
  tie.replaceChildren(...targets().map(({ target, label }) => new Option(label, target)));
  $('midi-connect').addEventListener('click', () => link.ask('midiConnect'));
  $('midi-learn').addEventListener('click', () => link.send('midiLearn', tie.value));
  $('midi-forget').addEventListener('click', () => link.send('midiForget', tie.value));

  const oscOn = $('osc-on');
  const oscPort = $('osc-port');
  oscOn.addEventListener('change', () => link.send('osc', { on: oscOn.checked }));
  oscPort.addEventListener('change', () => {
    const port = Math.round(Number(oscPort.value));
    if (Number.isInteger(port) && port >= OSC_PORTS.least && port <= OSC_PORTS.most) link.send('osc', { port });
    // A port that cannot be listened on is not sent, and the field goes back to the one in use.
    else oscPort.value = String(link.state.control?.osc?.port ?? '');
  });

  $('control-list').addEventListener('click', () => list.toggle());
  $('diagnostics-button').addEventListener('click', () => link.send('diagnostics'));

  // The line on where to send, asked again whenever the setup changes.
  let asked = '';
  async function showWhere(osc) {
    const key = JSON.stringify(osc ?? null);
    if (key === asked) return;
    asked = key;
    $('osc-where').textContent = oscWhere(osc, osc?.on && !osc.why ? await addresses() : []);
    list.refresh();
  }

  return {
    list,
    render(state, changed) {
      if (!changed.has('control')) return;
      const control = state.control ?? {};
      $('midi-connect').textContent = control.midi || 'connect midi';
      $('midi-learn').textContent = control.learn || 'learn';
      $('midi-heard').textContent = `midi: ${control.heard?.midi ?? 'not connected'}`;
      $('osc-heard').textContent = `osc: ${control.heard?.osc ?? 'off'}`;
      const osc = control.osc;
      if (osc) {
        oscOn.checked = Boolean(osc.on);
        if (document.activeElement !== oscPort) oscPort.value = String(osc.port ?? '');
      }
      showWhere(osc);
      const diagnostics = control.diagnostics ?? {};
      $('diagnostics-button').setAttribute('aria-pressed', String(Boolean(diagnostics.open)));
      const opening = Boolean(diagnostics.open) && $('diagnostics').hidden;
      $('diagnostics').hidden = !diagnostics.open;
      if (diagnostics.open) {
        $('diagnostics-stats').textContent = diagnostics.stats ?? '';
        $('diagnostics-log').textContent = (diagnostics.log ?? []).join('\n');
      }
      // They are the last thing in a column that scrolls, so they open below its edge:
      // brought into sight as they open, or the button seems to do nothing.
      if (opening) $('diagnostics').scrollIntoView({ block: 'nearest' });
    },
  };
}
