// scripts/lib/run-together.mjs backs `npm run dev`. These run real child
// Node processes, so they cover the stop-the-other-one behaviour for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prefixLines, runTogether } from '../lib/run-together.mjs';

const node = (name: string, code: string) => ({ name, command: process.execPath, args: ['-e', code] });
const LONG_RUNNING = "console.log('up'); setInterval(() => {}, 1000);";

function collect() {
  let text = '';
  return { write: (chunk: string) => { text += chunk; }, lines: () => text.split('\n').filter(Boolean) };
}

// Waits until the output contains a line, so a test acts only once a
// process is really running.
async function waitFor(out: ReturnType<typeof collect>, line: string): Promise<void> {
  for (let i = 0; i < 200 && !out.lines().includes(line); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(out.lines().includes(line), `never saw "${line}" in ${JSON.stringify(out.lines())}`);
}

test('prefixLines prefixes whole lines across split chunks and CRLF', () => {
  const out = collect();
  const lines = prefixLines('[app]', out.write);
  lines.push('VITE re');
  lines.push('ady\r\nLocal: http://localhost:5173\npart');
  assert.deepEqual(out.lines(), ['[app] VITE ready', '[app] Local: http://localhost:5173']);
  lines.flush();
  assert.deepEqual(out.lines().at(-1), '[app] part');
});

test('every output line, stdout and stderr, carries its process name', async () => {
  const out = collect();
  const run = runTogether(
    [node('server', "console.log('listening on :8081'); console.error('warn: x'); setTimeout(() => {}, 500);"), node('app', LONG_RUNNING)],
    { write: out.write },
  );
  await run.done;
  assert.ok(out.lines().includes('[server] listening on :8081'));
  assert.ok(out.lines().includes('[server] warn: x'));
  assert.ok(out.lines().includes('[app] up'));
});

test('a process that exits non-zero stops the other and the result is non-zero', async () => {
  const out = collect();
  const run = runTogether(
    [node('server', LONG_RUNNING), node('app', "setTimeout(() => process.exit(3), 300);")],
    { write: out.write },
  );
  await waitFor(out, '[server] up');
  const started = Date.now();
  assert.equal(await run.done, 3);
  assert.ok(Date.now() - started < 10_000, 'the long-running server was not stopped');
  assert.ok(out.lines().includes('[app] exited with code 3'));
});

test('the result is always a usable non-zero exit code after a failure', async () => {
  // Windows reports 4294967295 for this; POSIX wraps it to 255.
  const run = runTogether([node('server', 'process.exit(4294967295)'), node('app', LONG_RUNNING)], { write: () => {} });
  const code = await run.done;
  assert.ok(code >= 1 && code <= 255, `exit code ${code}`);
});

test('stop() (Ctrl+C) stops both and resolves 0', async () => {
  const out = collect();
  const run = runTogether([node('server', LONG_RUNNING), node('app', LONG_RUNNING)], { write: out.write });
  await waitFor(out, '[server] up');
  await waitFor(out, '[app] up');
  run.stop();
  assert.equal(await run.done, 0);
});

test('a command that cannot start fails the run instead of hanging', async () => {
  const out = collect();
  const run = runTogether(
    [{ name: 'server', command: 'definitely-not-a-real-command-bf', args: [] }, node('app', LONG_RUNNING)],
    { write: out.write },
  );
  assert.equal(await run.done, 1);
  assert.ok(out.lines().some((l) => l.startsWith('[server] failed to start')));
});
