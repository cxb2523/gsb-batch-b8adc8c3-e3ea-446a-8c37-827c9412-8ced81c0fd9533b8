/*
 * Multiplayer cell client.
 *
 * Architecture (see the "Fast-Paced Multiplayer" readings in README):
 *   - The local cell is predicted immediately on a fixed 60 Hz step from the
 *     mouse input, so movement is smooth and never rolled back by server
 *     snapshots.
 *   - The server broadcasts a full, fixed-rate snapshot of every live player.
 *     Remote cells are rendered with bounded snapshot interpolation (a small
 *     fixed delay), which turns 10 Hz authoritative snapshots into smooth
 *     60 Hz motion without ever jumping backwards.
 *   - Player removal is driven by an explicit `player:left` event and
 *     reconciled from every full snapshot; pending snapshots are purged of
 *     removed uids so a closed page can never be resurrected from the buffer.
 *
 * The global names `clientPlayers`, `clientUid`, `moveX`/`moveY` and
 * `window.updateDebugger` are kept as inspection hooks for browser automation.
 */
const socket = window.io();
const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d');

const SECOND = 1000;
const FPS = 60;
const STEP_MS = SECOND / FPS;
const FPS_INTERVAL = Math.floor(STEP_MS);

// Render remote entities this far behind the newest snapshot. Snapshot cadence
// is 100 ms; the delay must be at least one snapshot interval so two bracketing
// snapshots are always available.
const INTERPOLATION_DELAY_MS = 110;
// Hard cap on buffered snapshots: bounded memory regardless of uptime.
const MAX_SNAPSHOTS = 20;

const DEFAULT_CONFIG = { maxX: 1000, maxY: 1000 };

let clientConfig = { ...DEFAULT_CONFIG };
// Live render-state map: uid -> player state used by the renderer. The local
// uid entry is the predicted cell; every other entry is interpolation state.
let clientPlayers = {};
let clientUid = null;
let xOffset = 0;
let yOffset = 0;
// Mouse direction. The original mapping clamps the raw pixel offset from the
// canvas center into [-1, 1]; keep the same convention so control feel and
// automation coordinates match the original game.
let moveX = 0;
let moveY = 0;

// Bounded interpolation buffer: [{ t: <performance.now() at receipt>, players: <snapshot map> }]
const snapshotBuffer = [];

let simulationStarted = false;
let renderStarted = false;
let stepCount = 0;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const getRoundedInterval = () => {
  const now = Date.now();
  return Math.floor(now / FPS_INTERVAL) * FPS_INTERVAL;
};

function setCanvasSize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (canvas.width !== width) {
    canvas.width = width;
  }
  if (canvas.height !== height) {
    canvas.height = height;
  }
}

setCanvasSize();
window.addEventListener('resize', setCanvasSize);

/* ------------------------------------------------------------------ */
/* State inspection hooks                                              */
/* ------------------------------------------------------------------ */

function publishDebugState() {
  window.updateDebugger = {
    clientUid,
    clientConfig,
    players: clientPlayers,
    playerCount: Object.keys(clientPlayers).length,
    moveX,
    moveY,
    snapshotBufferLength: snapshotBuffer.length,
    stepCount,
    roundedInterval: getRoundedInterval(),
  };
}

window.__agario = {
  get clientUid() {
    return clientUid;
  },
  get move() {
    return { moveX: moveX, moveY: moveY };
  },
  get stepCount() {
    return stepCount;
  },
  getPlayers() {
    return clientPlayers;
  },
  getState() {
    return {
      clientUid: clientUid,
      moveX: moveX,
      moveY: moveY,
      config: clientConfig,
      playerCount: Object.keys(clientPlayers).length,
      players: JSON.parse(JSON.stringify(clientPlayers)),
    };
  },
  // Allows automation/probes to drive the same input path as a mouse.
  setMove(nextMoveX, nextMoveY) {
    moveX = clamp(Number(nextMoveX) || 0, -1, 1);
    moveY = clamp(Number(nextMoveY) || 0, -1, 1);
  },
};

publishDebugState();

/* ------------------------------------------------------------------ */
/* Player lifecycle                                                    */
/* ------------------------------------------------------------------ */

/**
 * Remove a cell from the rendered state and from every buffered snapshot so
 * later interpolation can never re-add it.
 *
 * @param {string} uid
 */
function removePlayer(uid) {
  if (!uid || uid === clientUid) {
    return;
  }
  if (Object.prototype.hasOwnProperty.call(clientPlayers, uid)) {
    delete clientPlayers[uid];
  }
  for (let i = 0; i < snapshotBuffer.length; i += 1) {
    const bufferedPlayers = snapshotBuffer[i].players;
    if (bufferedPlayers && Object.prototype.hasOwnProperty.call(bufferedPlayers, uid)) {
      delete bufferedPlayers[uid];
    }
  }
  publishDebugState();
}

/**
 * Make sure every uid in a full snapshot has a render view. New players are
 * seeded at their authoritative position; existing views are only moved by the
 * interpolation pass (never overwritten directly, which would cause jumps).
 *
 * @param {Object<string, Object>} snapshot
 */
function reconcilePlayers(snapshot) {
  Object.keys(snapshot).forEach(uid => {
    if (uid === clientUid) {
      return;
    }
    if (!clientPlayers[uid]) {
      const player = snapshot[uid];
      clientPlayers[uid] = {
        uid: player.uid,
        color: player.color,
        radius: player.radius,
        x: player.x,
        y: player.y,
        speed: player.speed || 3,
        moveX: player.moveX || 0,
        moveY: player.moveY || 0,
        clientTime: player.clientTime,
      };
    }
  });

  // Full snapshots are authoritative membership lists. Drop views for uids the
  // server no longer reports (backup for a missed `player:left` event).
  Object.keys(clientPlayers).forEach(uid => {
    if (uid !== clientUid && !snapshot[uid]) {
      delete clientPlayers[uid];
    }
  });
}

/* ------------------------------------------------------------------ */
/* Networking                                                          */
/* ------------------------------------------------------------------ */

socket.on('join', (serverUid, joinData) => {
  if (!serverUid) {
    return;
  }

  clientUid = serverUid;
  if (joinData && joinData.config) {
    clientConfig = { ...DEFAULT_CONFIG, ...joinData.config };
  }

  // Adopt the server's initial full roster as the starting render state. On a
  // socket.io reconnect this replaces the previous connection's roster; the
  // single simulation loop keeps running and simply picks up the new uid.
  const initialPlayers = (joinData && joinData.players) || {};
  clientPlayers = {};
  Object.keys(initialPlayers).forEach(uid => {
    clientPlayers[uid] = { ...initialPlayers[uid] };
  });
  if (!clientPlayers[clientUid]) {
    clientPlayers[clientUid] = {
      uid: clientUid,
      color: '#4dc9f6',
      radius: 40,
      x: clientConfig.maxX / 2,
      y: clientConfig.maxY / 2,
      speed: 3,
      moveX: 0,
      moveY: 0,
    };
  }

  snapshotBuffer.length = 0;
  publishDebugState();
  startSimulation();
  startRendering();
});

socket.on('sync', snapshot => {
  if (!snapshot || typeof snapshot !== 'object') {
    return;
  }
  snapshotBuffer.push({ t: performance.now(), players: snapshot });
  while (snapshotBuffer.length > MAX_SNAPSHOTS) {
    snapshotBuffer.shift();
  }
  reconcilePlayers(snapshot);
});

socket.on('player:left', payload => {
  const uid = typeof payload === 'string' ? payload : payload && payload.uid;
  removePlayer(uid);
});

// Notify the server immediately when the page is closed/hidden. The server also
// cleans up on socket disconnect; this makes the removal path independent of
// transport close timing and keeps the cell gone within the 2 s requirement.
function sendLeave() {
  try {
    socket.emit('leave');
  } catch (error) {
    // Socket may already be closed; the disconnect handler is the fallback.
  }
}

window.addEventListener('pagehide', () => {
  sendLeave();
  try {
    socket.close();
  } catch (error) {
    // ignore
  }
});

window.addEventListener('beforeunload', sendLeave);

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */

function handlePointerMove(event) {
  if (!event || typeof event.clientX !== 'number') {
    return;
  }
  moveX = clamp(event.clientX - canvas.width / 2, -1, 1);
  moveY = clamp(event.clientY - canvas.height / 2, -1, 1);
}

// Listen on both the canvas (direct dispatched events without bubbling still
// reach it) and the window (trusted automation/real mouse events bubble up).
canvas.addEventListener('mousemove', handlePointerMove);
window.addEventListener('mousemove', handlePointerMove);
canvas.addEventListener('pointermove', handlePointerMove);
window.addEventListener('pointermove', handlePointerMove);

/* ------------------------------------------------------------------ */
/* Simulation + interpolation                                          */
/* ------------------------------------------------------------------ */

/**
 * Advance the local cell one fixed step from the current input. This is the
 * client-side prediction: it runs every 16 ms regardless of server round-trip
 * and is never corrected by snapshots, which is why the local cell cannot
 * jump back to an old server coordinate.
 */
function stepLocalPlayer() {
  const player = clientPlayers[clientUid];
  if (!player) {
    return;
  }
  const verifiedMoveX = clamp(moveX, -1, 1);
  const verifiedMoveY = clamp(moveY, -1, 1);

  player.moveX = verifiedMoveX;
  player.moveY = verifiedMoveY;
  player.x = clamp(player.x + verifiedMoveX * (player.speed || 3), 0, clientConfig.maxX);
  player.y = clamp(player.y + verifiedMoveY * (player.speed || 3), 0, clientConfig.maxY);
  player.clientTime = getRoundedInterval();

  socket.emit('update', clientUid, {
    moveX: moveX,
    moveY: moveY,
    clientTime: player.clientTime,
  });
}

/**
 * Write interpolated remote positions into the render views. The output is
 * continuous across snapshot boundaries and bounded to the buffered segment,
 * so remote cells glide instead of snapping between 10 Hz snapshots.
 *
 * @param {number} now performance.now() timestamp of this simulation step
 */
function updateRemoteInterpolation(now) {
  if (snapshotBuffer.length === 0) {
    return;
  }

  const renderTime = now - INTERPOLATION_DELAY_MS;

  let previous = snapshotBuffer[0];
  let next = snapshotBuffer[snapshotBuffer.length - 1];

  if (renderTime <= previous.t) {
    // Before the oldest buffered sample: hold the oldest authoritative state.
    next = previous;
  } else if (renderTime >= next.t) {
    // After the newest sample (e.g. a stalled timer): use the latest state.
    previous = next;
  } else {
    for (let i = 0; i < snapshotBuffer.length - 1; i += 1) {
      if (snapshotBuffer[i].t <= renderTime && renderTime <= snapshotBuffer[i + 1].t) {
        previous = snapshotBuffer[i];
        next = snapshotBuffer[i + 1];
        break;
      }
    }
  }

  const span = next.t - previous.t;
  const alpha = span > 0 ? clamp((renderTime - previous.t) / span, 0, 1) : 1;
  const previousPlayers = previous.players || {};
  const nextPlayers = next.players || {};

  Object.keys(nextPlayers).forEach(uid => {
    if (uid === clientUid) {
      return;
    }
    const target = nextPlayers[uid];
    let view = clientPlayers[uid];
    if (!view) {
      view = {
        uid: target.uid,
        color: target.color,
        radius: target.radius,
        x: target.x,
        y: target.y,
        speed: target.speed || 3,
        moveX: target.moveX || 0,
        moveY: target.moveY || 0,
        clientTime: target.clientTime,
      };
      clientPlayers[uid] = view;
    }

    const source = previousPlayers[uid] || target;
    view.color = target.color;
    view.radius = target.radius;
    view.speed = target.speed || view.speed || 3;
    view.moveX = target.moveX;
    view.moveY = target.moveY;
    view.clientTime = target.clientTime;
    view.x = source.x + (target.x - source.x) * alpha;
    view.y = source.y + (target.y - source.y) * alpha;
  });
}

/**
 * One fixed simulation step: predict the local cell and emit its input.
 */
function simulateStep(now) {
  stepLocalPlayer();
  updateRemoteInterpolation(now);
  publishDebugState();
  stepCount += 1;
}

/**
 * Self-correcting fixed-rate simulation scheduler.
 *
 * Simulation (prediction + network emit + interpolation) is driven by a
 * timer rather than requestAnimationFrame on purpose: browsers suspend rAF in
 * background/hidden tabs, which would freeze a cell when several pages are
 * open and the player is looking at another one. Timers keep firing (throttled
 * by the browser in background), so the cell and its update stream stay alive.
 * The loop is started exactly once per page; reconnects re-enter the `join`
 * handler but never start a second loop (which previously duplicated movement
 * and update streams).
 */
function startSimulation() {
  if (simulationStarted) {
    return;
  }
  simulationStarted = true;

  let expectedTime = performance.now() + STEP_MS;

  function tick() {
    const now = performance.now();
    const drift = now - expectedTime;

    simulateStep(now);

    expectedTime += STEP_MS;
    const delay = Math.max(0, STEP_MS - drift);
    setTimeout(tick, delay);
  }

  setTimeout(tick, STEP_MS);
}

/**
 * Render loop at the display refresh rate. It only paints the state that the
 * simulation timer keeps up to date; it never advances simulation itself.
 */
function startRendering() {
  if (renderStarted) {
    return;
  }
  renderStarted = true;

  function renderFrame() {
    requestAnimationFrame(renderFrame);
    draw();
  }

  requestAnimationFrame(renderFrame);
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function drawCircle({ x, y, radius, color }) {
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI, false);
  context.fillStyle = color;
  context.fill();
}

/**
 * @param {number} playerX
 * @param {number} playerY
 */
function drawGrid(playerX, playerY) {
  // Space between grid lines.
  const dx = 70;
  const dy = 70;

  const gridOffsetX = playerX % dx;
  const gridOffsetY = playerY % dy;

  context.beginPath();

  for (let x = -gridOffsetX; x <= canvas.width; x += dx) {
    context.moveTo(x, 0);
    context.lineTo(x, canvas.height);
  }

  for (let y = -gridOffsetY; y <= canvas.height; y += dy) {
    context.moveTo(0, y);
    context.lineTo(canvas.width, y);
  }

  context.strokeStyle = 'lightgray';
  context.stroke();
}

let angle = 0;
let distance = 1;

function drawDebugger() {
  const player = clientPlayers[clientUid];
  if (!player) {
    return;
  }
  angle = Math.atan2(moveY, moveX);
  distance = Math.sqrt(moveX * moveX + moveY * moveY);

  const debuggableValues = [
    ['angle', angle.toFixed(2)],
    ['distance', distance.toFixed(2)],
    ['x', Math.round(player.x)],
    ['y', Math.round(player.y)],
    ['players', Object.keys(clientPlayers).length],
    ['latency', Date.now() - (player.clientTime || Date.now())],
  ];
  const fontSize = 24;
  const padding = 4;
  debuggableValues.forEach(([key, val], index) => {
    context.font = `normal ${fontSize}px Arial, sans-serif`;
    context.fillStyle = 'black';
    context.fillText(`${key}: ${val}`, fontSize, (index + 1) * (fontSize + padding));
  });
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);

  const clientPlayer = clientPlayers[clientUid];
  if (!clientPlayer) {
    return;
  }

  xOffset = canvas.width / 2 - clientPlayer.x;
  yOffset = canvas.height / 2 - clientPlayer.y;

  drawGrid(clientPlayer.x, clientPlayer.y);

  Object.keys(clientPlayers).forEach(uid => {
    const player = clientPlayers[uid];
    if (!player || typeof player.x !== 'number' || typeof player.y !== 'number') {
      return;
    }
    drawCircle({
      x: player.x + xOffset,
      y: player.y + yOffset,
      radius: player.radius,
      color: player.color,
    });
  });

  drawDebugger();
}
