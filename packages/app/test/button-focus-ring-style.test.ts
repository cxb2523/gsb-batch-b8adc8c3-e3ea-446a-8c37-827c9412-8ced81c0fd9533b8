// No jsdom in this repo, so CSS contracts are pinned at source level
// (pattern: packages/app/test/waiting-share-style.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

const ruleFor = (selector: RegExp): string => {
  const match = css.match(new RegExp(`${selector.source}[^{]*\{([^}]*)\}`));
  assert.ok(match, `no rule for ${selector.source}`);
  return match[1] ?? '';
};

test('secondary and plain buttons show a ring on keyboard focus', () => {
  for (const selector of [/\.btn-secondary:focus-visible/, /\.btn-plain:focus-visible/]) {
    assert.match(ruleFor(selector), /outline:\s*2px solid var\(--accent\);/);
  }
});

test('the ring reuses the existing focus-ring colour and width, no new colours', () => {
  const touchRing = ruleFor(/\.touch-btn:focus-visible\s*/);
  const buttonRing = ruleFor(/\.btn-plain:focus-visible\s*/);
  assert.equal(buttonRing.trim(), touchRing.trim());
});

test('the ring is on :focus-visible only, so a mouse click shows none', () => {
  assert.doesNotMatch(css, /\.btn-(secondary|plain):focus\s*[,{]/);
});
