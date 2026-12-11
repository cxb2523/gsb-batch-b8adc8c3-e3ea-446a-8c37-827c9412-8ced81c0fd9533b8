const { Server } = require('socket.io');
const Players = require('./Players');
const config = require('./config');
const metrics = require('./metrics');
const server = require('./server');

// Snapshot broadcasts are full-state and fixed-rate. Each message contains
// exactly one entry per live player (no per-frame timestamp duplication), so
// its size stays proportional to the number of open pages and is independent
// of how long the server has been running.
const SYNC_INTERVAL_MS = 100;

// Short heartbeats bound how long a half-open connection (browser process
// killed, close frame lost) can leave a stale cell: detection is on the order
// of pingInterval + pingTimeout (~2 s). Normal page closes also send an
// explicit `leave` event and a clean socket disconnect, so removal is
// typically near-instant (well under the 2 s SLA).
const io = new Server(server, {
  pingInterval: 1000,
  pingTimeout: 1000,
});

function broadcastSnapshot() {
  const snapshot = Players.snapshot();
  const payload = JSON.stringify(snapshot);
  metrics.recordSync(Buffer.byteLength(payload, 'utf8'));
  io.sockets.emit('sync', snapshot);
}

/**
 * Single cleanup path for both the explicit client `leave` message (sent from
 * pagehide/beforeunload) and the socket `disconnect` event. Removal is
 * idempotent and every remaining client is told immediately; the following
 * full snapshot also reconciles any client that missed the event.
 *
 * @param {string} uid
 */
function handlePlayerLeft(uid) {
  if (!uid) {
    return;
  }
  const removed = Players.remove(uid);
  if (!removed) {
    return;
  }
  metrics.recordLeave();
  console.log(new Date().toISOString(), 'User left:', uid);
  io.emit('player:left', uid);
  broadcastSnapshot();
}

io.on('connection', socket => {
  const uid = socket.id;
  Players.add(uid);
  metrics.recordJoin();
  console.log(new Date().toISOString(), 'User connected:', uid);

  socket.emit('join', uid, {
    players: Players.snapshot(),
    config,
  });

  // Publish the newcomer to existing pages immediately rather than waiting
  // for the next periodic sync.
  broadcastSnapshot();

  socket.on('update', (clientUid, data) => {
    // The socket id is authoritative; the client-supplied uid is accepted for
    // protocol compatibility but never trusted for state lookup.
    Players.update(uid, data);
  });

  socket.on('leave', () => {
    handlePlayerLeft(uid);
  });

  socket.on('disconnect', () => {
    handlePlayerLeft(uid);
  });
});

setInterval(broadcastSnapshot, SYNC_INTERVAL_MS);

module.exports = {
  io,
  broadcastSnapshot,
};
