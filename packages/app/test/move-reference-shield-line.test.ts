// Regression coverage for issue #85: the move reference must say what shield does.
// Same fake-DOM harness as the Controls and local-match-warning tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

test('the move reference shows one plain shield line with the player binding', async () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div') as unknown as HTMLElement;
    const { MoveReferencePanel } = await import('../src/ui/move-reference-panel.ts');
    const panel = new MoveReferencePanel(parent);
    try {
      panel.show();
      const list = panel.root.querySelector('.move-reference-list') as unknown as FakeElement | null;
      const shieldRows = (list?.children ?? []).filter((c) => c.classList.contains('move-reference-shield'));
      assert.equal(shieldRows.length, 1, 'exactly one shield line per character tab');
      const row = shieldRows[0];
      assert.equal(row?.querySelector('.move-reference-name')?.textContent, 'Shield');
      assert.equal(
        row?.querySelector('.move-reference-input')?.textContent,
        'L Shift',
        'shows the default P1 shield binding when nothing is remapped',
      );
      assert.match(
        row?.querySelector('.move-reference-desc')?.textContent ?? '',
        /hold on the ground to block incoming hits/i,
      );
      assert.match(
        row?.querySelector('.move-reference-desc')?.textContent ?? '',
        /broken shield leaves you stunned/i,
      );
    } finally {
      panel.hide();
    }
  } finally {
    dom.restore();
  }
});
