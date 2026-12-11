// The portal manifest names the current client bundle on bashfighter.com.
// The build writes it next to the bundle (vite.config.itch.ts); the stable
// loader a portal hosts (loader.ts) reads it, so the portal copy never goes
// stale when the bundle or PROTOCOL_VERSION changes.

export interface PortalManifest {
  /** The module entry script. */
  entry: string;
  /** Stylesheets the entry needs. */
  styles: string[];
}

/** Reads the entry script and stylesheets out of a built index.html. */
export function manifestFromHtml(html: string): PortalManifest {
  const tags = html.match(/<(?:script|link)\b[^>]*>/g) ?? [];
  const attr = (tag: string, name: string): string | undefined =>
    new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

  const entries = tags
    .filter((tag) => tag.startsWith('<script') && attr(tag, 'type') === 'module')
    .map((tag) => attr(tag, 'src'));
  const styles = tags
    .filter((tag) => tag.startsWith('<link') && attr(tag, 'rel') === 'stylesheet')
    .map((tag) => attr(tag, 'href'));

  const entry = entries[0];
  if (entries.length !== 1 || !entry) throw new Error('index.html must have exactly one module script');
  if (styles.some((href) => !href)) throw new Error('stylesheet link without href');
  return { entry, styles: styles as string[] };
}

/**
 * Validates a fetched manifest. Every URL must live under `origin`, so a
 * wrong or tampered manifest cannot make the loader run code from elsewhere.
 */
export function parseManifest(json: unknown, origin: string): PortalManifest {
  const value = json as Partial<PortalManifest> | null;
  if (typeof value?.entry !== 'string' || !Array.isArray(value.styles) || !value.styles.every((s) => typeof s === 'string')) {
    throw new Error('malformed portal manifest');
  }
  for (const url of [value.entry, ...value.styles]) {
    if (!url.startsWith(`${origin}/`)) throw new Error(`manifest URL outside ${origin}: ${url}`);
  }
  return { entry: value.entry, styles: value.styles };
}
