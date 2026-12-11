// The control desk's actions on the output page: each request that arrives over the link,
// checked by readAction, is handed to the page's own function of the same name. Clear screen
// belongs to the single window, so on the output page its target and its switch do nothing.
import { readAction } from '../link/actions.js';
import { fromTransfer } from '../link/files.js';
import { LINK_VERSION } from '../link/state.js';
import { readTarget } from '../control/targets.js';

// The actions whose request is answered with what the page's function gives back.
const ANSWERED = new Set(['copyLook', 'exportBank', 'midiConnect']);

// `deps` holds the page's functions, one for each action in ACTIONS_IN (src/link/actions.js)
// under the action's own name, each taking the action's arguments: `switch(name, on)`, for
// one, and `playFiles(files)`, which is given File objects made from the bytes that came.
// `post(message)` sends a message back over the link, `output` says this is the output
// page, and the optional `log(text)` is told of an action that failed.
export function createActions({ post, output = false, log = () => {}, ...deps }) {
  // Whether the request is for clear screen, under its name or an old one.
  function clears({ name, args }) {
    if (name === 'switch') return args[0] === 'clear';
    if (name === 'run') {
      const to = readTarget(args[0]);
      return to?.kind === 'do' && to.name === 'clear';
    }
    return false;
  }

  const answer = (id, value) => post({ v: LINK_VERSION, kind: 'answer', id, value });

  // Does what `message` asks. An answered action resolves once its answer has been posted;
  // anything else is done at once. Never throws.
  function run(message) {
    const asked = readAction(message);
    if (!asked) return undefined;
    if (output && clears(asked)) return undefined;
    const does = deps[asked.name];
    if (typeof does !== 'function') return undefined;
    const args = asked.name === 'playFiles' ? [fromTransfer(asked.args[0])] : asked.args;
    const failed = (error) => log(`the desk's ${asked.name} failed: ${error && error.message}`);
    if (!ANSWERED.has(asked.name)) {
      try {
        const done = does(...args);
        // Some of the page's functions are asynchronous: a failure later is caught as well.
        if (done && typeof done.catch === 'function') done.catch(failed);
      } catch (error) {
        failed(error);
      }
      return undefined;
    }
    // A request with no id has nobody waiting for its answer.
    return Promise.resolve()
      .then(() => does(...args))
      .then(
        (value) => value,
        (error) => {
          failed(error);
          return null;
        },
      )
      .then((value) => {
        if (asked.id !== undefined) answer(asked.id, value ?? null);
      });
  }

  return { run };
}
