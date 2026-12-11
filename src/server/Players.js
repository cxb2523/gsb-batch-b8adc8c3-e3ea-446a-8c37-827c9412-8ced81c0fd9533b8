const randomColor = require('randomcolor');
const config = require('./config');
const helpers = require('./helpers');

const clamp = (value, min, max) => {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return min;
  }
  return Math.max(min, Math.min(max, number));
};

/**
 * Authoritative in-memory player registry.
 *
 * The registry is the single source of truth for connected cells. Every
 * connected socket owns exactly one record keyed by its socket id, and the
 * record is deleted as soon as the socket leaves or disconnects. Snapshots
 * are plain JSON-safe objects so broadcast payloads never alias live state
 * and never contain historical frames.
 */
const players = {};

function createPlayer(uid) {
  return {
    uid,
    color: randomColor(),
    radius: 40,
    x: helpers.random(config.maxX),
    y: helpers.random(config.maxY),
    speed: 3,
    moveX: 0,
    moveY: 0,
    clientTime: helpers.getRoundedInterval(),
  };
}

function toSnapshotPlayer(player) {
  return {
    uid: player.uid,
    color: player.color,
    radius: player.radius,
    x: player.x,
    y: player.y,
    speed: player.speed,
    moveX: player.moveX,
    moveY: player.moveY,
    clientTime: player.clientTime,
  };
}

class Players {
  /**
   * @param {string} uid socket id
   * @return {Object|undefined}
   */
  static add(uid) {
    if (!uid || typeof uid !== 'string') {
      return undefined;
    }
    // Connection events are unique per socket, but keep add idempotent so a
    // duplicated event can never overwrite an existing cell.
    if (players[uid]) {
      return players[uid];
    }
    players[uid] = createPlayer(uid);
    return players[uid];
  }

  /**
   * @param {string} [uid]
   * @return {Object}
   */
  static get(uid) {
    if (uid) {
      return players[uid];
    }
    return players;
  }

  /**
   * A fresh, bounded, JSON-safe map of every live player. The payload size is
   * O(number of connected players) and never grows with uptime.
   *
   * @return {Object<string, Object>}
   */
  static snapshot() {
    const snapshot = {};
    const uids = Object.keys(players);
    for (let i = 0; i < uids.length; i += 1) {
      const uid = uids[i];
      snapshot[uid] = toSnapshotPlayer(players[uid]);
    }
    return snapshot;
  }

  static count() {
    return Object.keys(players).length;
  }

  static keys() {
    return Object.keys(players);
  }

  /**
   * Apply one movement input step from a client update. Input is validated
   * and clamped, and the resulting position is clamped to the world bounds so
   * a cell can never leave the map.
   *
   * @param {string} uid
   * @param {Object} data
   * @param {number} data.moveX
   * @param {number} data.moveY
   * @param {number} [data.clientTime]
   * @return {Object|undefined}
   */
  static update(uid, data) {
    const player = players[uid];
    if (!player || !data || typeof data !== 'object') {
      return undefined;
    }

    const moveX = clamp(data.moveX, -1, 1);
    const moveY = clamp(data.moveY, -1, 1);

    player.moveX = moveX;
    player.moveY = moveY;

    if (Number.isFinite(data.clientTime)) {
      player.clientTime = data.clientTime;
    }

    player.x = clamp(player.x + moveX * player.speed, 0, config.maxX);
    player.y = clamp(player.y + moveY * player.speed, 0, config.maxY);

    return player;
  }

  /**
   * Remove a player record. Idempotent: returns true only when a record was
   * actually deleted, which lets the connection and explicit-leave paths share
   * one cleanup routine without double-broadcasting.
   *
   * @param {string} uid
   * @return {boolean}
   */
  static remove(uid) {
    if (uid && players[uid]) {
      delete players[uid];
      return true;
    }
    return false;
  }

  /**
   * Test/utility helper: drop every record.
   */
  static clear() {
    const uids = Object.keys(players);
    for (let i = 0; i < uids.length; i += 1) {
      delete players[uids[i]];
    }
  }
}

module.exports = Players;
