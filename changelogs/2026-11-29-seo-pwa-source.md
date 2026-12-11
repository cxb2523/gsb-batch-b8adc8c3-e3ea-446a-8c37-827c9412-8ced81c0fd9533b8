# Source links, SEO / GEO, PWA, and a short vite config

## Context

Requests: link the page to its GitHub source and author; make the home page discoverable by search engines and AI
agents (SEO and GEO); support service workers and PWA as ran does; the vite config had grown too complex.

Starting state: `vite.config.ts` was 174 lines (service-worker plugin, license-notice plugin, chunk rules inline);
`index.html` had a title, a one-line description and a canonical; no manifest, icons, Open Graph, structured data,
robots, sitemap or llms.txt; no link to the source anywhere in the game.

## Thinking and evaluation

- ran's docs site (`packages/docs`) keeps `vite.config.ts` to the config and puts build steps in `build/` and
  machine-read files in `public/`; ran uses no PWA plugin. Same here: the two plugins and the chunk rules moved to
  `build/` unchanged (the build output was byte-identical before the PWA work), the existing service worker stays, and
  no dependency is added.
- GEO: an `llms.txt` that says what the game is, how to play, the controls, the technology and where the source is,
  plus JSON-LD that ties the game, its source code and its author together. The author node reuses the `@id` chaxus.com
  and ran.chaxus.com publish, so search engines see one person.
- Facts in `llms.txt` were checked against the code: the first draft said five missions; the game has three
  (railyard → office → Pier 9, `world/levels/index.ts`).

## Approach

- `build/service-worker.ts`, `build/license-notices.ts`, `build/chunks.ts`; `vite.config.ts` is 19 lines.
- `public/manifest.webmanifest` and icons (SVG, 192, 512, maskable 512, apple-touch 180, favicon 32) drawn as a sight
  ring with the accent dot on the game's ink; head links and `theme-color`.
- Head: title and description, Open Graph and Twitter cards with `og.jpg` (the title screen at 1200×630), JSON-LD
  (`Person`, `VideoGame`, `SoftwareSourceCode`), a `noscript` summary with links; `robots.txt` (open to all crawlers),
  `sitemap.xml`, `llms.txt`.
- Title and pause screens: "GitHub · chaxus/cordon" and "chaxus.com" links.

## Problems and fixes

- e2e "a second visit loads from the service worker" failed: the new manifest and icons were fetched from the network
  on the second visit (the worker only served `/assets/` and `/`). The service-worker build now precaches the files the
  head links and the manifest's icons, read from `index.html` (no second list), and serves them cache-first; their bytes
  go into the version hash because `public/` files keep their names across builds.

## Verification

- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (556), `pnpm build`, e2e with system Chrome (8/8).
- Browser: manifest and all icons, `robots.txt`, `sitemap.xml`, `llms.txt`, `og.jpg` return 200; JSON-LD parses; both
  links on the title and pause screens.

## Leftovers

- Not checked on the live domain: Lighthouse PWA install prompt, rich-result validators.
