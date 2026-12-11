// The win screen fills #win-headline and #win-subtitle when a match ends.
// They sit inside a role="status" live region so a screen reader announces
// the result. No jsdom here, so the template is pinned at source level
// (pattern: packages/app/test/end-screen-clarity.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const winScreen = readFileSync(new URL('../src/ui/win-screen.ts', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

const liveRegion = (): string => {
  const open = winScreen.indexOf('<div class="win-result" role="status">');
  assert.ok(open > 0, 'the result container is not a role="status" live region');
  const rest = winScreen.slice(open);
  const close = rest.search(/<\/div>\s*<\/div>/);
  assert.ok(close > 0, 'could not find the end of the live region');
  return rest.slice(0, close);
};

test('the headline and subtitle are inside the role="status" region', () => {
  const region = liveRegion();
  assert.match(region, /id="win-headline"/);
  assert.match(region, /id="win-subtitle"/);
});

test('buttons stay outside the live region, so only the result is announced', () => {
  assert.doesNotMatch(liveRegion(), /<button/);
});

test('show() still writes the result into those same elements', () => {
  assert.match(winScreen, /this\.headline = this\.root\.querySelector\('#win-headline'\)/);
  assert.match(winScreen, /this\.subtitle = this\.root\.querySelector\('#win-subtitle'\)/);
  const show = winScreen.slice(winScreen.indexOf('  show(winnerIndex'));
  assert.match(show, /this\.headline\.textContent = /);
  assert.match(show, /this\.subtitle\.textContent = /);
});

test('the wrapper keeps the centred column layout the lines had before', () => {
  assert.match(css, /\.win-result \{\s*display: flex;\s*flex-direction: column;\s*align-items: center;\s*\}/);
});
