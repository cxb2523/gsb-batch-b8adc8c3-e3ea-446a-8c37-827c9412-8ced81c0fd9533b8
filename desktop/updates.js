// Finding out whether a newer version of the app has been released. Nothing here runs by
// itself: the app asks only when someone picks "Check for updates", and what it is told is
// where the newer version's page is, which opens in their browser. Nothing is downloaded
// or installed.

// Where newer versions of the app are to be had.
export const RELEASES = 'https://github.com/1337raspberry/pulsrweb/releases';
// The address that sends its visitor on to the newest release's page. Drafts and
// pre-releases are passed over, so a release candidate is never offered as an update.
// GitHub's API would say the same, but it answers only so many times an hour for each
// network address, which a shared connection can use up.
const LATEST = `${RELEASES}/latest`;
// The start of a release's own page, which ends with its tag.
const PAGE = `${RELEASES}/tag/`;
// Milliseconds an answer is waited for.
const WAIT_MS = 8000;

// A version as semver writes it: three numbers, then for a pre-release a hyphen and its
// parts, with any build label after a plus left out of the comparison. A leading `v`, as a
// release's tag has, is allowed.
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

// A version's numbers and its pre-release parts, or null for what is not a version.
function read(text) {
  const found = typeof text === 'string' ? VERSION.exec(text.trim()) : null;
  if (!found) return null;
  return { numbers: [Number(found[1]), Number(found[2]), Number(found[3])], parts: found[4] ? found[4].split('.') : [] };
}

// Which of two pre-releases is the later: below zero, zero or above it, as a sort wants.
// Parts are compared in turn, a number below a word, and the one that runs out first is the
// earlier. Numbers inside a part count as numbers, so that `rc10` follows `rc9`.
function order(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const plain = [/^\d+$/.test(a[i]), /^\d+$/.test(b[i])];
    if (plain[0] !== plain[1]) return plain[0] ? -1 : 1;
    const by = a[i].localeCompare(b[i], 'en', { numeric: true });
    if (by) return by;
  }
  return a.length - b.length;
}

// Whether version `a` is later than version `b`. A pre-release is earlier than the release
// it leads to. What cannot be read as a version is never later, nor earlier.
export function newer(a, b) {
  const [one, other] = [read(a), read(b)];
  if (!one || !other) return false;
  for (let i = 0; i < 3; i++) {
    if (one.numbers[i] !== other.numbers[i]) return one.numbers[i] > other.numbers[i];
  }
  if (!one.parts.length || !other.parts.length) return !one.parts.length && other.parts.length > 0;
  return order(one.parts, other.parts) > 0;
}

// Where an address sends its visitor on to, without going there: the address, or null
// where it sends them nowhere, does not answer within `wait` milliseconds or cannot be
// reached. `net` is Electron's, whose requests go the way the system's own do.
export function forwardOf(net, address, wait = WAIT_MS) {
  return new Promise((resolve) => {
    const request = net.request({ url: address, method: 'HEAD', redirect: 'manual' });
    const timer = setTimeout(() => finish(null), wait);
    // Only the first answer counts: letting the request go can itself report an error.
    let finished = false;
    function finish(found) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(found);
      request.abort();
    }
    request.on('redirect', (status, method, to) => finish(to));
    request.on('response', () => finish(null));
    request.on('error', () => finish(null));
    request.end();
  });
}

// Asks for the newest release and says how the `current` version stands to it:
// `{ state: 'newer', version, url }` when there is a later one, `{ state: 'current', ... }`
// when there is not, and `{ state: 'unknown' }` when no answer came that could be used. It
// never throws. `forward(address)` resolves to where an address sends its visitor on to.
// `url` is the release's page, and always one of the project's own, since nothing else is
// read as a release: an answer cannot send anyone to another site.
export async function check(current, forward) {
  try {
    const url = await forward(LATEST);
    if (typeof url !== 'string' || !url.startsWith(PAGE)) return { state: 'unknown' };
    const tag = decodeURIComponent(url.slice(PAGE.length));
    if (!read(tag)) return { state: 'unknown' };
    const version = tag.trim().replace(/^v/, '');
    return { state: newer(version, current) ? 'newer' : 'current', version, url };
  } catch {
    return { state: 'unknown' };
  }
}
