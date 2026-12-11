import { parseManifest } from './manifest.ts';

// Stable loader a portal (itch.io) hosts instead of a full client copy. It
// fetches the manifest for the live bundle on bashfighter.com and runs it, so
// the portal never serves a client the match server rejects.

export interface LoaderDeps {
  fetchJson: (url: string) => Promise<unknown>;
  addStylesheet: (href: string) => void;
  importModule: (url: string) => Promise<unknown>;
}

export async function loadGame(manifestUrl: string, origin: string, deps: LoaderDeps): Promise<void> {
  const manifest = parseManifest(await deps.fetchJson(manifestUrl), origin);
  manifest.styles.forEach(deps.addStylesheet);
  await deps.importModule(manifest.entry);
}

/** Replaces the page with a retryable error. Text is set via textContent, never HTML. */
export function showUnreachable(root: HTMLElement, retry: () => void): void {
  const box = document.createElement('div');
  box.className = 'unreachable';
  const title = document.createElement('h1');
  title.textContent = "Couldn't reach the game server";
  const hint = document.createElement('p');
  hint.textContent = 'Check your connection, then try again. You can also play at bashfighter.com.';
  const button = document.createElement('button');
  button.textContent = 'Try again';
  button.addEventListener('click', retry);
  box.append(title, hint, button);
  root.replaceChildren(box);
}
