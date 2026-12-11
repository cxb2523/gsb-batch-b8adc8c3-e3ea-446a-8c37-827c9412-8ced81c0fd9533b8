import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CANVAS_LABEL, labelCanvas } from '../src/canvas-label.ts';

test('labelCanvas gives the canvas role="img" and the arena label', () => {
  const attrs = new Map<string, string>();
  labelCanvas({ setAttribute: (name, value) => { attrs.set(name, value); } });
  assert.equal(attrs.get('role'), 'img');
  assert.equal(attrs.get('aria-label'), CANVAS_LABEL);
  assert.match(CANVAS_LABEL, /Bash Fighter arena/);
  assert.match(CANVAS_LABEL, /Settings/);
});

// There is no jsdom or real GL canvas here, so check on the source that the
// renderer labels its canvas right where it attaches it.
test('the renderer labels its canvas when it appends it', () => {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  const append = source.indexOf('parent.appendChild(this.app.canvas);');
  assert.ok(append > 0, 'renderer no longer appends its canvas this way');
  assert.match(source.slice(append, append + 120), /labelCanvas\(this\.app\.canvas\);/);
});
