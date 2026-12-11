// What the hello handlers in this directory need from server/src/index.ts,
// passed in explicitly rather than imported: index.ts starts the HTTP and
// WebSocket servers, the RoomManager and the heartbeat interval as side
// effects of being imported, so nothing may import from it (#169).
// index.ts builds one of these once, after everything it references exists.
import type { ServerControlMessage, ErrorMessage } from '@bash-fighter/net/src/protocol.ts';
import type { RoomManager } from '../rooms.ts';
import type { Match } from '../match.ts';
import type { ClientConn, PendingSessionEnd } from '../client-conn.ts';

export interface HandlerDeps {
  manager: RoomManager;
  pendingSessionEnds: Map<string, PendingSessionEnd>;
  send(conn: ClientConn, msg: ServerControlMessage): void;
  closeWithError(conn: ClientConn, code: ErrorMessage['code'], message: string): void;
  logConn(conn: ClientConn, event: string, extra?: Record<string, unknown>): void;
  watcherSet(matchId: string): Set<string>;
  syncWatcherCount(match: { id: string; setWatcherCount: (n: number) => void }): void;
  broadcastLobby(match: Match): void;
  findIncumbentConn(matchId: string, slot: number): ClientConn | undefined;
  retireConn(conn: ClientConn): void;
  seatKey(matchId: string, slot: number): string;
}
