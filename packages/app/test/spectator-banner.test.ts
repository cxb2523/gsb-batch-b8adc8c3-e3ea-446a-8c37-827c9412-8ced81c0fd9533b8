import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

async function withBanner(
  fn: (ctx: {
    banner: import('../src/ui/spectator-banner.ts').SpectatorBanner;
    parent: FakeElement;
  }) => void,
): Promise<void> {
  const dom = installFakeDom();
  try {
    const { SpectatorBanner } = await import('../src/ui/spectator-banner.ts');
    const parent = new FakeElement('div');
    const banner = new SpectatorBanner(parent as unknown as HTMLElement);
    fn({ banner, parent });
  } finally {
    dom.restore();
  }
}

test('starts hidden, appends to parent, and renders spectator control hint', async () => {
  await withBanner(({ banner, parent }) => {
    assert.equal(parent.children.length, 1);
    assert.equal(banner.root.id, 'spectator-banner');
    assert.equal(banner.root.classList.contains('hidden'), true);
    const hint = (banner.root as unknown as FakeElement).querySelector('.hint');
    assert.ok(hint);
    assert.match(hint.textContent, /TAB cycle survivors/);
  });
});

test('show() reveals banner and formats placement ordinals, hide() restores hidden', async () => {
  await withBanner(({ banner }) => {
    const line = (banner.root as unknown as FakeElement).querySelector('.placement-line');
    assert.ok(line);

    banner.show(1, 8);
    assert.equal(banner.root.classList.contains('hidden'), false);
    assert.equal(line.textContent, 'You finished 1st of 8');

    banner.show(2, 6);
    assert.equal(line.textContent, 'You finished 2nd of 6');

    banner.show(3, 5);
    assert.equal(line.textContent, 'You finished 3rd of 5');

    banner.show(11, 12);
    assert.equal(line.textContent, 'You finished 11th of 12');

    banner.show(21, 24);
    assert.equal(line.textContent, 'You finished 21st of 24');

    banner.hide();
    assert.equal(banner.root.classList.contains('hidden'), true);
  });
});
