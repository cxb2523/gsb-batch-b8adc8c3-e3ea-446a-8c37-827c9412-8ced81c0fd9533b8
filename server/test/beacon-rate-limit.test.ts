// Tests for /api/title and /api/share rate limiting and async ordered stats writes (issue #175).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createShareClickHandler, createTitleBeaconHandler } from '../src/beacon-handlers.ts';
import { clientAddress } from '../src/rate-limit.ts';
import { createStatsRecorder } from '../src/stats-store.ts';

function readJsonLines(logPath: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, 'utf8')
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

async function withBeaconServer(
  run: (baseUrl: string, recorder: ReturnType<typeof createStatsRecorder>, advanceClock: (ms: number) => void) => Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beacon-test-'));
  const logPath = path.join(dir, 'nested', 'stats.jsonl');
  let now = 1_700_000_000_000;
  const recorder = createStatsRecorder({ logPath, now: () => now, asyncWrites: true });
  const handleTitle = createTitleBeaconHandler(recorder, {
    now: () => now,
    rateLimitWindowMs: 10_000,
    rateLimitMax: 3,
  });
  const handleShare = createShareClickHandler(recorder, {
    now: () => now,
    rateLimitWindowMs: 10_000,
    rateLimitMax: 2,
  });
  const server = http.createServer((req, res) => {
    if (req.url === '/api/title') {
      handleTitle(req, res);
      return;
    }
    if (req.url === '/api/share') {
      handleShare(req, res);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  try {
    await run(`http://127.0.0.1:${port}`, recorder, (ms) => {
      now += ms;
    });
  } finally {
    await recorder.flush();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('beacon: /api/title enforces per-client 429 limit and honors X-Real-IP behind loopback', async () => {
  await withBeaconServer(async (baseUrl, recorder, advanceClock) => {
    const titleBody = JSON.stringify({ event: 'view', w: 1280, h: 720, touch: false, playVisible: true });

    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${baseUrl}/api/title`, {
        method: 'POST',
        headers: { 'x-real-ip': '203.0.113.10' },
        body: titleBody,
      });
      assert.equal(res.status, 204);
    }

    const blocked = await fetch(`${baseUrl}/api/title`, {
      method: 'POST',
      headers: { 'x-real-ip': '203.0.113.10' },
      body: titleBody,
    });
    assert.equal(blocked.status, 429);
    const blockedBody = (await blocked.json()) as { ok: boolean; error: string };
    assert.equal(blockedBody.ok, false);

    // Distinct proxied client IP has an independent bucket.
    const otherClient = await fetch(`${baseUrl}/api/title`, {
      method: 'POST',
      headers: { 'x-real-ip': '203.0.113.11' },
      body: titleBody,
    });
    assert.equal(otherClient.status, 204);

    // Window expires cleanly.
    advanceClock(10_001);
    const afterWindow = await fetch(`${baseUrl}/api/title`, {
      method: 'POST',
      headers: { 'x-real-ip': '203.0.113.10' },
      body: titleBody,
    });
    assert.equal(afterWindow.status, 204);

    await recorder.flush();
    const lines = readJsonLines(recorder.logPath);
    assert.equal(lines.length, 5);
  });
});

test('beacon: /api/share enforces 429 and ignores X-Real-IP from non-loopback sockets', async () => {
  await withBeaconServer(async (baseUrl, recorder) => {
    for (let i = 0; i < 2; i += 1) {
      const res = await fetch(`${baseUrl}/api/share`, {
        method: 'POST',
        headers: { 'x-real-ip': '198.51.100.20' },
        body: JSON.stringify({ qa: false }),
      });
      assert.equal(res.status, 204);
    }

    const blocked = await fetch(`${baseUrl}/api/share`, {
      method: 'POST',
      headers: { 'x-real-ip': '198.51.100.20' },
      body: JSON.stringify({ qa: true }),
    });
    assert.equal(blocked.status, 429);
    const body = (await blocked.json()) as { ok: boolean };
    assert.equal(body.ok, false);

    const getRes = await fetch(`${baseUrl}/api/share`, { method: 'GET' });
    assert.equal(getRes.status, 405);

    await recorder.flush();
    const lines = readJsonLines(recorder.logPath);
    assert.equal(lines.length, 2);
  });

  const externalReq = {
    socket: { remoteAddress: '203.0.113.99' },
    headers: { 'x-real-ip': '198.51.100.1' },
  } as unknown as http.IncomingMessage;
  assert.equal(clientAddress(externalReq), '203.0.113.99');

  const loopbackReq = {
    socket: { remoteAddress: '::ffff:127.0.0.1' },
    headers: { 'x-real-ip': '198.51.100.1' },
  } as unknown as http.IncomingMessage;
  assert.equal(clientAddress(loopbackReq), '198.51.100.1');
});

test('beacon: asyncWrites batches burst stats writes while preserving FIFO ordering and stdout fallback', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'async-stats-test-'));
  const logPath = path.join(dir, 'stats.jsonl');
  let tick = 1_700_000_000_000;
  try {
    const recorder = createStatsRecorder({
      logPath,
      now: () => {
        tick += 1000;
        return tick;
      },
      asyncWrites: true,
    });

    for (let i = 0; i < 12; i += 1) {
      recorder.recordTitle({
        event: i % 2 === 0 ? 'view' : 'play',
        qa: false,
        w: 1000 + i,
        h: 720,
        touch: false,
        playVisible: true,
        source: `seq-${i}`,
      });
    }
    recorder.recordShare(true);

    await recorder.flush();
    const records = readJsonLines(logPath);
    assert.equal(records.length, 13);
    for (let i = 0; i < 12; i += 1) {
      assert.equal(records[i].type, 'title');
      assert.equal(records[i].source, `seq-${i}`);
      assert.equal(records[i].w, 1000 + i);
    }
    assert.equal(records[12].type, 'share');
    assert.equal(records[12].qa, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Unwritable logPath (directory blocking file) falls back cleanly without throwing.
  const blockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'async-stats-err-'));
  const regularFile = path.join(blockDir, 'not-a-dir');
  fs.writeFileSync(regularFile, 'x');
  try {
    const failingRecorder = createStatsRecorder({
      logPath: path.join(regularFile, 'stats.jsonl'),
      asyncWrites: true,
    });
    failingRecorder.recordShare(false);
    await failingRecorder.flush();
  } finally {
    fs.rmSync(blockDir, { recursive: true, force: true });
  }
});
