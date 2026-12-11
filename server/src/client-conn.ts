// The per-connection record the match server keeps for every WebSocket,
// plus the per-seat telemetry context stashed when one disconnects. Types
// only, so the hello handlers in ./handlers/ can use them without
// importing index.ts (which starts the server as a side effect). index.ts
// re-exports ClientConn, so its public exports are unchanged.
import type { WebSocket } from 'ws';
import type {
  SnapshotStreamEncoder,
  ClientSessionProfile,
  SessionReportMessage,
} from '@bash-fighter/net/src/protocol.ts';
import type { Match } from './match.ts';

export interface ClientConn {
  id: string;
  ws: WebSocket;
  match: Match | null;
  slot: number; // -1 = pure spectator / not yet assigned
  spectating: boolean;
  helloed: boolean;
  /** Set when this connection's seat has been handed to a newer connection
   *  via the stale-incumbent self-heal in handleResume (see retireConn).
   *  Once set, this connection's own eventual `close` event must NOT call
   *  markDisconnected again -- that seat may already be live under a
   *  different ClientConn by then, and re-marking it disconnected would
   *  invalidate a resume token that a currently-connected player still
   *  needs. A belated close from a socket the server has already retired
   *  is expected, not an error. */
  superseded: boolean;
  /** Per-connection delta-compression state for the snapshot broadcast --
   *  see [[Bandwidth Reduction Pass 2026-09-11]]. Deliberately per
   *  connection, not per match/slot: a fresh connection (new socket, incl.
   *  a resumed reconnect) always starts with a fresh encoder, so its very
   *  first snapshot is a full keyframe -- there is no way for a client to
   *  receive a delta against a baseline it could not possibly have. */
  snapshotEncoder: SnapshotStreamEncoder;
  /** Small, non-identifying client environment snapshot from `hello`, see
   *  ClientSessionProfile -- null until a hello with one arrives (an
   *  older client, or a resume, may never send one). Engagement-
   *  telemetry only, see docs/MEASUREMENT.md; never touches match state. */
  profile: ClientSessionProfile | null;
  /** Most recent `sessionReport` this connection has sent, or null if it
   *  never has. Overwritten in place -- only the latest matters, since
   *  `[sessionEnd]` logs a snapshot of "how things stood" when the
   *  session ended, not a full history. */
  lastReport: SessionReportMessage | null;
  /** Wall-clock time this connection was accepted, for the engagement-
   *  telemetry `[sessionEnd]` line's own bookkeeping (distinct from
   *  Seat.joinedAt, which survives a reconnect; this is this socket's own
   *  lifetime). */
  connectedAt: number;
  /** How many times this connection's seat has been resumed from a prior
   *  disconnect within this same match (see handleResume) -- 0 until a
   *  resume actually happens onto this seat. Carried onto the sessionEnd
   *  record so double-counted-vs-genuine-reconnect is visible in stats,
   *  see server/src/session-telemetry.ts's SessionEndConnLike. */
  reconnectCount: number;
  /** True when the client said at join that this connection came from a
   *  "Play again"/rematch action rather than the start screen. Kept on the
   *  connection because an auto-requeued player often never unloads the page
   *  and so sends no end-of-session report to carry the same flag. */
  requeuedAtJoin: boolean;
}

/** See pendingSessionEnds in index.ts for what this is and when it is
 *  created, adopted (handleResume) or emitted. */
export interface PendingSessionEnd {
  profile: ClientSessionProfile | null;
  lastReport: SessionReportMessage | null;
  reconnectCount: number;
  requeuedAtJoin: boolean;
}
