import test from 'node:test';
import assert from 'node:assert/strict';
import { portalSearch } from '../src/itch-bootstrap.ts';

const SERVER = 'wss://bashfighter.com/socket';
const params = (search: string | null) => {
  assert.notEqual(search, null, 'expected a rewritten query string');
  return new URLSearchParams(search ?? '');
};

test('bashfighter.com and its subdomains are left alone', () => {
  assert.equal(portalSearch('bashfighter.com', '', 'itch'), null);
  assert.equal(portalSearch('www.bashfighter.com', '?ref=x', undefined), null);
  assert.equal(portalSearch('staging.bashfighter.com', '', 'crazygames'), null);
});

test('a host that only ends in "bashfighter.com" is not our origin', () => {
  assert.equal(params(portalSearch('evilbashfighter.com', '', undefined)).get('server'), SERVER);
});

test('an explicit server param wins', () => {
  assert.equal(portalSearch('html.itch.zone', '?server=ws://localhost:8080', 'itch'), null);
});

test('a portal host gets the production server and the portal as ref', () => {
  const p = params(portalSearch('html.itch.zone', '', 'crazygames'));
  assert.equal(p.get('server'), SERVER);
  assert.equal(p.get('ref'), 'crazygames');
});

test('ref falls back to "itch" when no portal name is given', () => {
  assert.equal(params(portalSearch('html.itch.zone', '', undefined)).get('ref'), 'itch');
  assert.equal(params(portalSearch('html.itch.zone', '', '')).get('ref'), 'itch');
});

test('an existing ref and other params are kept', () => {
  const p = params(portalSearch('html.itch.zone', '?ref=newsletter&arena=the-quarry', 'itch'));
  assert.equal(p.get('ref'), 'newsletter');
  assert.equal(p.get('arena'), 'the-quarry');
  assert.equal(p.get('server'), SERVER);
});
