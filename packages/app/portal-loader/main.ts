import { loadGame, showUnreachable } from './loader.ts';

declare const __PORTAL_ORIGIN__: string;

const origin = __PORTAL_ORIGIN__;
// Separate from #app, which the game owns once it runs.
const status = document.getElementById('portal-status') as HTMLElement;

function start(): void {
  status.textContent = 'Loading Bash Fighter…';
  loadGame(`${origin}/portal/manifest.json`, origin, {
    fetchJson: async (url) => {
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`manifest HTTP ${response.status}`);
      return response.json();
    },
    addStylesheet: (href) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.crossOrigin = 'anonymous';
      link.href = href;
      document.head.append(link);
    },
    importModule: (url) => import(/* @vite-ignore */ url),
  }).then(
    () => status.remove(),
    () => showUnreachable(status, start),
  );
}

start();
