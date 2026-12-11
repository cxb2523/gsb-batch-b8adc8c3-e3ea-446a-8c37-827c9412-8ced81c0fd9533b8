import { expect, test } from 'vitest';
import { check, forwardOf, newer, RELEASES } from '../desktop/updates.js';

// Something to ask that sends every visitor on to one address.
const sending = (to) => async () => to;
const page = (tag) => `${RELEASES}/tag/${tag}`;

// Electron's `net`, as far as it is used: one request, which the test then answers through
// `fire(event, ...values)`.
function network() {
  const made = { options: null, heard: {}, ended: false, aborted: 0 };
  const request = {
    on: (event, hear) => { made.heard[event] = hear; },
    end: () => { made.ended = true; },
    abort: () => { made.aborted += 1; made.heard.error?.(new Error('aborted')); },
  };
  return { made, fire: (event, ...values) => made.heard[event](...values), request: (options) => { made.options = options; return request; } };
}

test('versions are ordered by their numbers, not as text', () => {
  expect(newer('0.2.4', '0.2.3')).toBe(true);
  expect(newer('0.10.0', '0.9.9')).toBe(true);
  expect(newer('1.0.0', '0.99.99')).toBe(true);
  expect(newer('v0.2.4', '0.2.3')).toBe(true);
  expect(newer('0.2.3', '0.2.3')).toBe(false);
  expect(newer('0.2.3', '0.2.4')).toBe(false);
});

test('a release candidate is older than the release it leads to', () => {
  expect(newer('0.2.3', '0.2.3-rc4')).toBe(true);
  expect(newer('0.2.3-rc4', '0.2.3')).toBe(false);
  expect(newer('0.2.3-rc4', '0.2.2')).toBe(true);
  expect(newer('0.2.3-rc10', '0.2.3-rc4')).toBe(true);
  expect(newer('0.2.3-rc4', '0.2.3-rc10')).toBe(false);
  expect(newer('0.2.3-rc.2', '0.2.3-rc')).toBe(true);
});

test('what is not a version is never newer, and nothing is newer than it', () => {
  for (const odd of ['', 'nightly', '1.2', '1.2.3.4', 'v', null, undefined, 7]) {
    expect(newer(odd, '0.2.3'), String(odd)).toBe(false);
    expect(newer('0.2.3', odd), String(odd)).toBe(false);
  }
});

test('a later release is reported with its own page', async () => {
  expect(await check('0.2.3', sending(page('v0.2.4')))).toEqual({ state: 'newer', version: '0.2.4', url: page('v0.2.4') });
});

test('the same release, or an older one, leaves this version current', async () => {
  expect(await check('0.2.3', sending(page('v0.2.3')))).toMatchObject({ state: 'current', version: '0.2.3' });
  expect(await check('0.2.4-rc1', sending(page('v0.2.3')))).toMatchObject({ state: 'current', version: '0.2.3' });
});

test('an answer that cannot be used is no answer, and nothing is thrown', async () => {
  const unknown = { state: 'unknown' };
  expect(await check('0.2.3', async () => { throw new Error('offline'); })).toEqual(unknown);
  // No release yet sends the visitor to the list, and a tag need not be a version.
  for (const to of [null, undefined, 7, '', RELEASES, page('nightly'), page(''), page('v0.2.4/assets'), page('%'), 'https://example.com/pulsr/releases/tag/v0.2.4', `${RELEASES}.example.com/tag/v0.2.4`, 'file:///etc/passwd']) {
    expect(await check('0.2.3', sending(to)), String(to)).toEqual(unknown);
  }
});

test('the address asked is the latest release\'s, which leaves out drafts and release candidates', async () => {
  const asked = [];
  await check('0.2.3', async (address) => { asked.push(address); return page('v0.2.3'); });
  expect(asked).toEqual(['https://github.com/1337raspberry/pulsrweb/releases/latest']);
});

test('where an address sends its visitor is read without going there', async () => {
  const net = network();
  const found = forwardOf(net, `${RELEASES}/latest`);
  expect(net.made.options).toEqual({ url: `${RELEASES}/latest`, method: 'HEAD', redirect: 'manual' });
  expect(net.made.ended).toBe(true);
  net.fire('redirect', 302, 'GET', page('v0.2.4'));
  expect(await found).toBe(page('v0.2.4'));
  expect(net.made.aborted).toBe(1);
});

test('an address that sends its visitor nowhere, fails or never answers gives nothing', async () => {
  const plain = network();
  const answered = forwardOf(plain, RELEASES);
  plain.fire('response', { statusCode: 200 });
  expect(await answered).toBe(null);

  const down = network();
  const failed = forwardOf(down, RELEASES);
  down.fire('error', new Error('offline'));
  expect(await failed).toBe(null);

  const silent = network();
  expect(await forwardOf(silent, RELEASES, 10)).toBe(null);
  expect(silent.made.aborted).toBe(1);
});
