# Portal builds that never go stale

A portal copy of the client goes stale when `PROTOCOL_VERSION` changes: the
server answers `protocol_mismatch`. So bashfighter.com builds and serves the
portal clients itself, on every deploy (`deploy/deploy.sh` runs
`npm run build:portals` after `npm run build`).

| Portal | What the portal hosts | What bashfighter.com serves |
|---|---|---|
| itch.io | `dist-itch-loader.zip` (`npm run build:itch-loader`): `index.html` + one small script | `/portal/`: the `PORTAL=itch` client with absolute asset URLs, plus `/portal/manifest.json` |
| CrazyGames | nothing; it iframes `https://bashfighter.com/cg/` | `/cg/`: the `PORTAL=crazygames` client |
| Smaz Games | full copy (`PORTAL=smaz npm run build:itch`) | nothing: Smaz forbids loaders, remote scripts and frames, and each upload needs a review |

## How the itch loader works

`packages/app/portal-loader/`: `main.ts` fetches `/portal/manifest.json`
(`{ entry, styles }`, written at build time by `vite.config.itch.ts` from the
built `index.html`), checks every URL is under the production origin, adds the
stylesheets and `import()`s the entry. If the manifest cannot be fetched it
shows "Couldn't reach the game server" with a Try again button. The client's
own `itch-bootstrap.ts` still adds `?server=` and `?ref=itch` when it runs on
the itch origin.

`PORTAL_ORIGIN` (default `https://bashfighter.com`) is baked into both the
loader and the `/portal/` build, so a local rehearsal can use another origin:
`PORTAL_ORIGIN=http://localhost:8100 npm run build:portals`.

## Server requirements (nginx, not in this repo's deploy)

`/portal/` is served from the static root the deploy publishes, and the
cross-origin module import needs CORS headers on it. `/cg/` must alias the
deployed build instead of a hand-copied directory:

```nginx
location ^~ /portal/ {
    try_files $uri =404;
    add_header Access-Control-Allow-Origin "*" always;
    add_header Cache-Control "no-cache" always;
}
location ^~ /portal/assets/ {
    try_files $uri =404;
    add_header Access-Control-Allow-Origin "*" always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
}
location ^~ /cg/ {
    alias /srv/bash-fighter/static/cg/;
    index index.html;
    add_header Cache-Control "no-cache" always;
}
```

The `/portal/` files are public static assets read without credentials, so
`*` is safe. (A `location` with its own `add_header` drops the parent's, hence
the repeated headers.)
