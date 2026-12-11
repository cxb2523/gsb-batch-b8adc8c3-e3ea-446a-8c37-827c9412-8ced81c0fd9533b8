#!/usr/bin/env node
// Builds the portal clients that bashfighter.com itself serves, so they are
// rebuilt by every deploy and never lag the live protocol. Run after
// `npm run build` (it writes inside packages/app/dist, which that build
// empties). See docs/PORTAL_BUILDS.md.
//
//   dist/portal/  PORTAL=itch client + manifest.json, fetched by the loader
//                 itch.io hosts (cross-origin, so absolute asset URLs)
//   dist/cg/      PORTAL=crazygames client, iframed by CrazyGames from /cg/
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'app');
const origin = process.env.PORTAL_ORIGIN ?? 'https://bashfighter.com';

function build(env) {
  execFileSync('npx', ['vite', 'build', '--config', 'vite.config.itch.ts'], {
    cwd: appDir,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

build({ PORTAL: 'itch', PORTAL_BASE: `${origin}/portal/`, PORTAL_OUT_DIR: 'dist/portal', PORTAL_MANIFEST: '1' });
build({ PORTAL: 'crazygames', PORTAL_BASE: './', PORTAL_OUT_DIR: 'dist/cg' });
