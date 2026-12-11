// `npm run dev` from the repo root: the match server and the Vite app in one
// terminal, each line prefixed [server] / [app]. Ctrl+C stops both; if either
// exits on its own the other is stopped too and its exit code is passed on.
// The two-terminal commands in README.md still work unchanged.
import { fileURLToPath } from 'node:url';
import { runTogether } from './lib/run-together.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

// Under `npm run`, npm_execpath is npm's own CLI script: run it with this
// Node, so no shell is needed on any platform.
const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error('scripts/dev.mjs: run this with `npm run dev` from the repo root.');
  process.exit(1);
}
const npmRunDev = (workspace) => ({
  command: process.execPath,
  args: [npmCli, 'run', 'dev', '--workspace', workspace],
  cwd: root,
});

const run = runTogether([
  { name: 'server', ...npmRunDev('@bash-fighter/server') },
  { name: 'app', ...npmRunDev('@bash-fighter/app') },
]);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => run.stop());
process.exitCode = await run.done;
