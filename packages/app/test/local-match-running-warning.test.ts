// Regression coverage for issue #86. Exercise the real panel constructors
// and show/hide methods using the same DOM fake as the Controls tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } from '@bash-fighter/input';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

for (const name of ['Move reference', 'Controls'] as const) {
  test(`${name} warns only for a local match and resets on reopening`, async () => {
    const dom = installFakeDom();
    let panel: { root: HTMLDivElement; isOpen: boolean; hide(): void } | undefined;
    try {
      const parent = new FakeElement('div') as unknown as HTMLElement;
      let show: (localMatchActive?: boolean) => void;
      if (name === 'Move reference') {
        const { MoveReferencePanel } = await import('../src/ui/move-reference-panel.ts');
        const moves = new MoveReferencePanel(parent);
        panel = moves;
        show = (localMatchActive) => moves.show(undefined, localMatchActive);
      } else {
        const { SettingsPanel } = await import('../src/ui/settings-panel.ts');
        const controls = new SettingsPanel(
          parent,
          { p1: DEFAULT_P1_BINDING, p2: DEFAULT_P2_BINDING, reducedMotion: false, volume: 1 },
          {
            onBindingChange: () => {},
            onReducedMotionChange: () => {},
            onVolumeChange: () => {},
          },
        );
        panel = controls;
        show = (localMatchActive) => controls.show(localMatchActive);
      }
      const warning = panel.root.querySelector('.local-match-running-warning');
      assert.ok(warning, 'the panel should render the warning');
      assert.equal(warning.textContent, 'Match continues while this is open.');
      assert.equal(warning.classList.contains('hidden'), true);

      show();
      assert.equal(panel.isOpen, true);
      assert.equal(warning.classList.contains('hidden'), true, 'hidden from the menu');
      panel.hide();

      show(true);
      assert.equal(panel.isOpen, true);
      assert.equal(warning.classList.contains('hidden'), false, 'visible during local play');
      panel.hide();
      assert.equal(panel.isOpen, false);

      show(false);
      assert.equal(warning.classList.contains('hidden'), true, 'hidden during online play');
      panel.hide();

      show(true);
      assert.equal(warning.classList.contains('hidden'), false);
      panel.hide();
      show();
      assert.equal(warning.classList.contains('hidden'), true, 'no stale warning on return to menu');
    } finally {
      panel?.hide();
      dom.restore();
    }
  });
}

// main.ts starts the whole game on import, so keep a small supplementary
// source-level wiring check for both entry points (in-match buttons and
// keyboard shortcuts); panel behavior is exercised above.
test('buttons and keyboard shortcuts only flag local matches', () => {
  const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const main = read('../src/main.ts');
  const shortcuts = read('../src/flow/shortcuts.ts');
  const session = read('../src/flow/match-session.ts');
  assert.match(session, /isLocalMatchRunning\(\): boolean \{\s*return Boolean\(this\.match && !this\.netMatch\);/);
  assert.match(main, /const openMoves = \(\): void => movesPanel\.show\(undefined, session\.isLocalMatchRunning\(\)\);/);
  assert.match(main, /const openSettings = \(\): void => settingsPanel\.show\(session\.isLocalMatchRunning\(\)\);/);
  assert.match(shortcuts, /else movesPanel\.show\(undefined, session\.isLocalMatchRunning\(\)\)/);
  assert.match(shortcuts, /else settingsPanel\.show\(session\.isLocalMatchRunning\(\)\)/);
});
