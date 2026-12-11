/**
 * Lightweight, bounded runtime statistics for the sync server.
 *
 * Only scalar counters and the latest broadcast size are kept so that the
 * server's memory footprint cannot grow with uptime or with the number of
 * sync rounds.
 */
const stats = {
  startedAt: Date.now(),
  syncBroadcasts: 0,
  lastSyncBytes: 0,
  maxSyncBytes: 0,
  playerJoins: 0,
  playerLeaves: 0,
};

function recordSync(byteLength) {
  stats.syncBroadcasts += 1;
  stats.lastSyncBytes = byteLength;
  if (byteLength > stats.maxSyncBytes) {
    stats.maxSyncBytes = byteLength;
  }
}

function recordJoin() {
  stats.playerJoins += 1;
}

function recordLeave() {
  stats.playerLeaves += 1;
}

function getMetrics(playerCount) {
  const memory = process.memoryUsage();
  return {
    uptimeMs: Date.now() - stats.startedAt,
    playerCount: typeof playerCount === 'number' ? playerCount : null,
    sync: {
      intervalMs: 100,
      broadcasts: stats.syncBroadcasts,
      lastMessageBytes: stats.lastSyncBytes,
      maxMessageBytes: stats.maxSyncBytes,
    },
    players: {
      joins: stats.playerJoins,
      leaves: stats.playerLeaves,
    },
    memory: {
      rss: memory.rss,
      heapTotal: memory.heapTotal,
      heapUsed: memory.heapUsed,
      external: memory.external,
      arrayBuffers: memory.arrayBuffers,
    },
  };
}

module.exports = {
  recordSync,
  recordJoin,
  recordLeave,
  getMetrics,
};
