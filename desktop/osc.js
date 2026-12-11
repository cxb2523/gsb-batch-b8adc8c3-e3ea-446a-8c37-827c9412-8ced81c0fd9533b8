// Reads OSC (Open Sound Control) packets: the messages control surfaces and VJ software
// send over the network. A packet is one message, or a bundle of messages and further
// bundles. A message is an address ("/pulsr/roll"), a list of type tags (",if") and the
// arguments those tags describe, every part padded out to a multiple of four bytes.
import dgram from 'node:dgram';

// Bundles inside bundles are followed no deeper than this.
const MOST_DEPTH = 4;
const MOST_MESSAGES = 64;
const text = new TextDecoder();

// The string at `at`, and where the next part starts; null if it runs off the end.
function readString(bytes, at) {
  let end = at;
  while (end < bytes.length && bytes[end] !== 0) end += 1;
  if (end >= bytes.length) return null;
  return { value: text.decode(bytes.subarray(at, end)), next: (end + 4) & ~3 };
}

function readMessage(bytes, view, start, end) {
  const address = readString(bytes, start);
  if (!address || !address.value.startsWith('/')) return null;
  const args = [];
  const tags = address.next < end ? readString(bytes, address.next) : null;
  if (!tags || !tags.value.startsWith(',')) return { address: address.value, args };
  let at = tags.next;
  for (const tag of tags.value.slice(1)) {
    if (tag === 'T') args.push(true);
    else if (tag === 'F') args.push(false);
    else if (tag === 'N' || tag === 'I') args.push(null);
    else if (tag === 'i' && at + 4 <= end) { args.push(view.getInt32(at)); at += 4; }
    else if (tag === 'f' && at + 4 <= end) { args.push(view.getFloat32(at)); at += 4; }
    else if (tag === 'd' && at + 8 <= end) { args.push(view.getFloat64(at)); at += 8; }
    else if (tag === 'h' && at + 8 <= end) { args.push(Number(view.getBigInt64(at))); at += 8; }
    else if (tag === 's' || tag === 'S') {
      const string = readString(bytes, at);
      if (!string || string.next > end) break;
      args.push(string.value);
      at = string.next;
    } else break; // A kind of argument not read here: where the next starts cannot be known.
  }
  return { address: address.value, args };
}

function readPacket(bytes, view, start, end, depth, into) {
  if (end - start < 4 || into.length >= MOST_MESSAGES) return;
  if (bytes[start] !== 0x23) { // not "#bundle"
    const message = readMessage(bytes, view, start, end);
    if (message) into.push(message);
    return;
  }
  if (depth >= MOST_DEPTH) return;
  // "#bundle" and its padding, then a time, then each part behind its length.
  let at = start + 16;
  while (at + 4 <= end) {
    const length = view.getInt32(at);
    at += 4;
    if (length <= 0 || at + length > end) return;
    readPacket(bytes, view, at, at + length, depth + 1, into);
    at += length;
  }
}

// The messages in `packet` (a Uint8Array or a Buffer), each { address, args }, in the
// order they came. Never throws: what cannot be read is left out.
export function readOsc(packet) {
  const into = [];
  try {
    const bytes = packet instanceof Uint8Array ? packet : new Uint8Array(packet);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    readPacket(bytes, view, 0, bytes.length, 0, into);
  } catch {
    // A malformed packet: whatever was read before it went wrong stands.
  }
  return into;
}

// Listens for packets on UDP `port`, on every network the computer is on or on `host`
// alone, calling `onMessage` with each message read from them. Resolves to
// { ok: true, close }, or to { ok: false, why } where the port cannot be had.
export function listenOsc(port, onMessage, host) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return Promise.resolve({ ok: false, why: 'not a port' });
  return new Promise((resolve) => {
    // Not shared with another program: one that holds the port already is reported, where
    // sharing would leave one of the two hearing nothing.
    const socket = dgram.createSocket('udp4');
    socket.once('error', (error) => {
      socket.close();
      resolve({ ok: false, why: error.code === 'EADDRINUSE' ? 'the port is in use' : error.code || 'error' });
    });
    socket.on('message', (packet) => {
      for (const message of readOsc(packet)) onMessage(message);
    });
    socket.bind(port, host, () => {
      // Past this point an error is one packet's, not the port's.
      socket.removeAllListeners('error');
      socket.on('error', () => {});
      resolve({ ok: true, close: () => socket.close() });
    });
  });
}
