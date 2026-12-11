import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement } from './helpers/fake-panel-dom.ts';
import { showKoPop } from '../src/ui/ko-pop.ts';

test('showKoPop is a no-op when document is unavailable', () => {
  const g = globalThis as Record<string, unknown>;
  const previousDocument = g.document;
  g.document = undefined;
  try {
    assert.doesNotThrow(showKoPop);
  } finally {
    g.document = previousDocument;
  }
});

test('showKoPop appends an accessible KO pop and removes it after 700 ms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const g = globalThis as Record<string, unknown>;
  const previousDocument = g.document;
  const body = new FakeElement('body');
  g.document = {
    createElement: (tag: string) => new FakeElement(tag),
    body,
  };
  try {
    showKoPop();

    const pops = body.children.filter((child) => child.classList.contains('ko-pop'));
    assert.equal(pops.length, 1);
    assert.equal(pops[0]?.textContent, 'KO!');
    assert.equal((pops[0] as unknown as Record<string, string>)['aria-hidden'], 'true');

    t.mock.timers.tick(699);
    assert.equal(body.children.length, 1);
    t.mock.timers.tick(1);
    assert.equal(body.children.length, 0);
  } finally {
    g.document = previousDocument;
  }
});
