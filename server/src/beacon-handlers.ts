// Rate-limited HTTP handlers for unauthenticated beacon endpoints (/api/share, /api/title).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { clientAddress, createRateLimiter, sendJson } from './rate-limit.ts';
import { parseTitleBeacon, type StatsRecorder } from './stats-store.ts';

const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_TITLE_RATE_LIMIT_MAX = 30;
const DEFAULT_SHARE_RATE_LIMIT_MAX = 20;
const DEFAULT_SHARE_MAX_BODY_BYTES = 256;
const DEFAULT_TITLE_MAX_BODY_BYTES = 512;

/** Configuration overrides for beacon HTTP handlers (primarily for tests). */
export interface BeaconHandlerOptions {
  now?: () => number;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
  maxBodyBytes?: number;
}

function createRateLimitedBeaconHandler(
  defaultRateLimitMax: number,
  defaultMaxBodyBytes: number,
  onBody: (raw: string) => void,
  options: BeaconHandlerOptions = {},
) {
  const now = options.now ?? Date.now;
  const maxBodyBytes = options.maxBodyBytes ?? defaultMaxBodyBytes;
  const limiter = createRateLimiter(
    options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
    options.rateLimitMax ?? defaultRateLimitMax,
  );

  return function handleBeacon(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }

    const address = clientAddress(req);
    const ts = now();
    if (!limiter.check(address, ts)) {
      sendJson(res, 429, { ok: false, error: 'too many requests, try again later' });
      return;
    }
    limiter.record(address, ts);

    let body = '';
    req.on('data', (chunk: Buffer) => {
      if (body.length < maxBodyBytes) body += chunk.toString('utf8');
    });
    req.on('error', () => {
      // Client aborted upload; nothing to record or respond to.
    });
    req.on('end', () => {
      onBody(body);
      res.writeHead(204).end();
    });
  };
}

/** Counts end-screen "Share result" clicks; the body is only {qa}. */
export function createShareClickHandler(recorder: StatsRecorder, options: BeaconHandlerOptions = {}) {
  return createRateLimitedBeaconHandler(
    DEFAULT_SHARE_RATE_LIMIT_MAX,
    DEFAULT_SHARE_MAX_BODY_BYTES,
    (body) => {
      let qa = false;
      try {
        qa = (JSON.parse(body) as { qa?: unknown }).qa === true;
      } catch {
        // A malformed body still counts as a click.
      }
      recorder.recordShare(qa);
    },
    options,
  );
}

/** Title-screen view/play beacon; see stats-store.ts parseTitleBeacon. */
export function createTitleBeaconHandler(recorder: StatsRecorder, options: BeaconHandlerOptions = {}) {
  return createRateLimitedBeaconHandler(
    DEFAULT_TITLE_RATE_LIMIT_MAX,
    DEFAULT_TITLE_MAX_BODY_BYTES,
    (body) => {
      let parsed = null;
      try {
        parsed = parseTitleBeacon(JSON.parse(body));
      } catch {
        parsed = null;
      }
      if (parsed) recorder.recordTitle(parsed);
    },
    options,
  );
}
