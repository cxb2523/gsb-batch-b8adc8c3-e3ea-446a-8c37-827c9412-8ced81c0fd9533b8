// Run several long-lived processes side by side (used by scripts/dev.mjs).
// Each output line is prefixed with its process name. When one process
// exits, the others are stopped and the result is that first exit code, so
// a crashed server never leaves a Vite server running on its own.
import { spawn, spawnSync } from 'node:child_process';

const isWindows = process.platform === 'win32';

/** Splits a stream of text chunks into lines and writes each with a prefix. */
export function prefixLines(prefix, write) {
  let pending = '';
  return {
    push(chunk) {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) write(`${prefix} ${line}\n`);
    },
    flush() {
      if (pending) write(`${prefix} ${pending}\n`);
      pending = '';
    },
  };
}

// npm runs the real server behind a shell, so the whole process tree has to
// go: a process group on POSIX, taskkill /T on Windows.
function stopTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
}

/**
 * @param {{ name: string, command: string, args: string[], cwd?: string }[]} commands
 * @param {{ write?: (text: string) => void }} [options]
 * @returns {{ done: Promise<number>, stop: () => void }} `done` resolves with
 *   the first process's exit code (1 if it died from a signal), or 0 once
 *   `stop()` was called.
 */
export function runTogether(commands, { write = (text) => process.stdout.write(text) } = {}) {
  let stopped = false;
  let result = null;
  let running = commands.length;
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });

  const children = commands.map(({ name, command, args, cwd }) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: !isWindows });
    for (const stream of [child.stdout, child.stderr]) {
      const out = prefixLines(`[${name}]`, write);
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => out.push(chunk));
      stream.on('end', () => out.flush());
    }
    // 'close' rather than 'exit' so the last output lines are written first.
    // A process that fails to start can report both 'error' and 'close'.
    let ended = false;
    const end = (code, message) => {
      if (ended) return;
      ended = true;
      if (!stopped) write(`[${name}] ${message}\n`);
      finish(code);
      running -= 1;
      if (running === 0) resolveDone(result);
    };
    child.on('error', (err) => end(1, `failed to start: ${err.message}`));
    child.on('close', (code, signal) => end(code ?? 1, `exited with ${signal ?? `code ${code}`}`));
    return child;
  });

  // The first exit decides the result; everything still running is stopped.
  // A killed process on Windows reports 4294967295, which is not a usable
  // exit code, so anything outside 1..255 becomes 1.
  function finish(code) {
    if (result !== null) return;
    result = stopped || code === 0 ? 0 : code > 0 && code < 256 ? code : 1;
    for (const child of children) stopTree(child);
  }

  return {
    done,
    stop() {
      stopped = true;
      finish(0);
    },
  };
}
