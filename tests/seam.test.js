import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// main.js reaches the page's controls only through the objects createControls makes, so
// that a page with no controls of its own can hand it stand-ins of the same shape.
const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('main.js reaches the controls only through the control objects', () => {
  expect(source).not.toMatch(/document\.body\.dataset\.view\s*=/);
  expect(source).not.toMatch(/document\.body\.classList\.\w+\('(handled|files|options|dropping|performing|clearing)'/);
  expect(source).not.toMatch(/\$\('(hint|status|standing|what|end|picker)'\)/);
  expect(source).not.toMatch(/Key\.hidden\s*=|setAttribute\('aria-pressed'/);
  expect(source).not.toMatch(/from '\.\/ui\/(status|intro|inputs|transport|diagnostics|list|poster)\.js'/);
});
