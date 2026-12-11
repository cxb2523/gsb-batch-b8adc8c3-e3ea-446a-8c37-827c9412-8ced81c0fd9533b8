import { BootShell } from './shell/boot-shell';
import { initAnalytics } from './analytics';
import { onLocaleChange, translate } from './i18n';
import { Div, View, createRoot } from '@alixex/ranview';

import appStyles from './styles.css?inline';

const div = Div;
const view = View;

let bootCopy = '';

const paintBootCopy = (): void => {
  const node = document.querySelector('#boot-msg');
  const mark = document.querySelector('.boot-mark');
  const boot = document.querySelector('#boot');
  if (!(node instanceof HTMLElement)) {
    return;
  }
  // Refresh while boot is still visible (ignore once dismissed).
  if (
    boot instanceof HTMLElement &&
    (boot.classList.contains('done') || boot.classList.contains('is-done'))
  ) {
    return;
  }
  // Engine `bootDom` owns progress labels on #boot-msg. Locale changes must not
  // stomp those back to the catalog `ui.boot` string (breaks Ready detection).
  if (mark instanceof HTMLElement) {
    mark.textContent = translate('ui.wordmark');
  }
  const catalogBoot = translate('ui.boot');
  if (!node.textContent || node.textContent === bootCopy) {
    bootCopy = catalogBoot;
    node.textContent = catalogBoot;
  }
};

const mountShell = (): void => {
  createRoot((): void => {
    const shell = document.querySelector('#shell');
    if (!(shell instanceof HTMLElement)) {
      throw new TypeError('#shell missing');
    }
    // Game source (Three.js from npm). Expects #app / #view / #ui / #boot.
    const canvas = view('canvas').attr('id', 'view').attr('tabindex', '0');
    const ui = div().attr('id', 'ui');
    const bootMark = div().class('boot-mark').text(translate('ui.wordmark'));
    const bootMessage = div().attr('id', 'boot-msg').class('boot-sub').text(bootCopy);
    const bootBar = div().class('boot-bar').children(view('i').attr('id', 'boot-fill'));
    const boot = div().attr('id', 'boot').children(bootMark, bootMessage, bootBar);
    const root = div().attr('id', 'app').children(canvas, ui, boot);
    shell.replaceChildren(root.build());
  });
};

const chrome = new BootShell({
  mark: 'Cordon',
  styleKey: 'cordon',
  styles: appStyles,
}).mount();

bootCopy = translate('ui.boot');
mountShell();
chrome.setBootMessage(bootCopy);
onLocaleChange(() => {
  paintBootCopy();
});

const enginePromise: Promise<unknown> = import('./engine').catch((error: unknown) => {
  chrome.showBootError(error);
  return undefined;
});

initAnalytics();

// Repeat visits hit the SW cache (scripts/sw-template.js); skip registration in dev so edits are not cached
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.warn('[sw] register failed', error);
    });
  });
}

export { enginePromise, mountShell };
