// The desk's end of its channel to the hidden output page. The page sends its state, whole
// and then as changes; the desk sends named actions, `{ name, args }`, and for an action that
// is answered, an `id` that the page's answer carries back.
import { applyMessage, LINK_VERSION } from '../link/state.js';

const isObject = (x) => typeof x === 'object' && x !== null;

// `port` is a MessagePort. Asks for the whole state as soon as it is made. Returns:
// - `state`: the page's state as last heard, part by part;
// - `send(name, ...args)`: an action;
// - `post(name, args, transfer)`: an action whose arguments hold buffers to be moved, not copied;
// - `ask(name, ...args)`: an answered action, resolving to its answer (null if the link closes first);
// - `onChange(handler)`: `handler(state, changed)` after each message that changes the state,
//   with `changed` the set of part names it carried;
// - `close()`.
export function createDeskLink(port) {
  let state = {};
  let asked = 0;
  const waiting = new Map();
  const handlers = [];

  port.onmessage = (event) => {
    const message = event.data;
    if (!isObject(message) || message.v !== LINK_VERSION) return;
    if (message.kind === 'answer') {
      const resolve = waiting.get(message.id);
      if (!resolve) return;
      waiting.delete(message.id);
      resolve(message.value ?? null);
      return;
    }
    const next = applyMessage(state, message);
    if (next === state) return;
    state = next;
    const changed = new Set(Object.keys(message.kind === 'state' ? message.state : message.parts));
    for (const handler of handlers) handler(state, changed);
  };

  const post = (name, args = [], transfer = []) => port.postMessage({ name, args }, transfer);

  const link = {
    get state() {
      return state;
    },
    send: (name, ...args) => post(name, args),
    post,
    ask(name, ...args) {
      asked += 1;
      const id = asked;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        port.postMessage({ name, args, id });
      });
    },
    onChange(handler) {
      handlers.push(handler);
    },
    close() {
      for (const resolve of waiting.values()) resolve(null);
      waiting.clear();
      port.onmessage = null;
      port.close();
    },
  };
  link.send('hello');
  return link;
}
