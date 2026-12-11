var pokiDebug = false;
var postRunDone = false;
var theDomLoaded = false;
var pokiInited = false;
var gameReadyToStart = false;
var requestedCanvas = false;
var adblocker = false;
var gameStarted = false;
var updatedScreenSize = false;
var startupTimeStr = "";
var loadProgressFrac = 0;
var fakeProgressPercentStart = 80 + Math.random() * 15;
window.addEventListener("DOMContentLoaded", domContentLoaded);
window.addEventListener("load", function () {
  console.log("Load event received");
  if (inIframe()) {
    document.addEventListener("click", (ev) => {
      let canvas = document.getElementById("canvas");
      if (canvas) {
        canvas.focus();
      }
    });
  }
});

function inIframe() {
  try {
    return window.self !== window.top;
  } catch (e) {
    return true;
  }
}

function updateLoadProgress() {
  let progressElement = document.getElementById("progress");
  if (progressElement) {
    progressElement.value = Math.round(
      loadProgressFrac * fakeProgressPercentStart
    );
    progressElement.max = 100;
  }
  if (loadProgressFrac >= 1) {
    console.log("Loading done");
    tryStartGame();
  }
}

function domContentLoaded() {
  initPokiSdk();
  console.log("DOM content loaded event received");
  let canvas = document.getElementById("canvas");
  canvas.addEventListener("contextmenu", stopContextMenu);
  if (!postRunDone) {
    resizeCanvas(false);
  }
  window.addEventListener("blur", (ev) => setGameFocus(false));
  window.addEventListener("focus", (ev) => {
    setGameFocus(true);
    // Returning to the window/tab may reveal a changed viewport (window was
    // resized while backgrounded, display scaling changed, etc.).
    reconcileScreenSize();
  });
  canvas.onpointerdown = beginPointerDrag;
  canvas.onpointerup = endPointerDrag;
  theDomLoaded = true;
}

function beginPointerDrag(e) {
  let canvas = document.getElementById("canvas");
  canvas.setPointerCapture(e.pointerId);
}

function endPointerDrag(e) {
  let canvas = document.getElementById("canvas");
  canvas.releasePointerCapture(e.pointerId);
}

function setGameFocus(f) {
  if (postRunDone) {
    Module.ccall("set_game_focus", "v", ["number"], [f]);
  }
}

function canBeGameGuid(str) {
  return str && str.match("([A-F]|[0-9]){16}");
}

function getMeta(metaName) {
  const metas = document.getElementsByTagName("meta");
  for (let i = 0; i < metas.length; i++) {
    if (metas[i].getAttribute("name") === metaName) {
      return metas[i].getAttribute("content");
    }
  }
  return "";
}

function getCSSRgb(color) {
  return `rgb(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(
    color[2]
  )})`;
}
let lastGradientStyleStr = "";
let lastDeepLinkLoadFraction = 0;

function getGradientStr(frac) {
  let fromColor = [frac * 0x70, frac * 0xe1, frac * 0xfd];
  let toColor = [frac * 0x00, frac * 0xa2, frac * 0xff];
  let str = `linear-gradient(135deg, ${getCSSRgb(fromColor)}, ${getCSSRgb(
    toColor
  )})`;
  return str;
}

function hideOverlayGradient() {
  var gradient = document.getElementById("gradient");
  gradient.style.display = "none";
}
var showedStartGameError = false;

function setPokiInited() {
  pokiInited = true;
}

function initPokiSdk() {
  setPokiInited();
}

function hideOverlay() {
  var playContent = document.getElementById("play_content");
  playContent.style.display = "none";
  hideOverlayGradient();
}

function startGame() {
  try {
    console.log("Registering event listeners");
    window.addEventListener("beforeunload", function (event) {
      Module.ccall("app_terminate_if_necessary", "v");
    });
    window.addEventListener("unload", function (event) {
      Module.ccall("app_terminate_if_necessary", "v");
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        // Re-sync geometry before resuming the game: the viewport may have
        // changed while the tab was hidden (resize/snap/display change), and
        // a long background stay can leave the GL/canvas state stale.
        reconcileScreenSize();
        Module.ccall("app_resume", "v");
      } else {
        Module.ccall("app_pause", "v");
        scheduleScreenSync();
      }
    });
    console.log("Confirming accept in app");
    try {
      Module.ccall("user_accepted_and_clicked", "v");
      Module.ccall(
        "set_is_mobile",
        "v",
        ["number"],
        [matchMedia("(pointer:coarse)").matches]
      );
    } catch (err4) {}
    gameStarted = true;
    if (!updatedScreenSize) {
      resizeCanvas(true);
    }
  } catch (err) {
    if (!showedStartGameError) {
      let foundModuleAsm = false;
      let additionalInfo = "";
      try {
        if (Module["asm"]) {
          foundModuleAsm = true;
        }
      } catch (err2) {}
      if (!foundModuleAsm) {
        additionalInfo += "Could not find Module.asm";
      }
      console.log(
        `Error when starting game. Try to reload the page. Error message: ${err}. ${additionalInfo}`
      );
      showedStartGameError = true;
    }
  }
}
var pokiStopped = true;

function pokiEnsureStop() {
  if (!pokiStopped) {
    pokiStopped = true;
  }
}

function pokiEnsureStart() {
  if (pokiStopped) {
    pokiStopped = false;
  }
}
var startGameAttempts = 0;
var tryStartGameTimeout = null;

function tryStartGame() {
  console.log("tryStartGame()", gameReadyToStart);
  if (gameReadyToStart) {
    return;
  }
  if (!postRunDone || !theDomLoaded || !pokiInited) {
    startGameAttempts++;
    if (startGameAttempts == 20) {
      return;
    }
    if (tryStartGameTimeout != null) {
      clearTimeout(tryStartGameTimeout);
    }
    tryStartGameTimeout = setTimeout(tryStartGame, startGameAttempts * 100);
    console.log("Not ready to start game yet...");
    return;
  }
  gameReadyToStart = true;
  console.log("Starting game");
  startGame();
}

function simpleLogC(str) {
  if (postRunDone) {
    Module.ccall("log_simple", "v", ["string"], [str]);
  } else {
    console.log(str);
  }
}

function appErrorC(code, str) {
  if (postRunDone) {
    Module.ccall("app_error", "v", ["number", "string"], [code, str]);
  } else {
    console.error(str, code);
  }
}

function simpleAppErrorC(str) {
  appErrorC(1, str);
}

function parseUrlArgument(name) {
  let result = "";
  let str = window.location.search;
  if (str.length > 0 && str[0] == "?") {
    var arr = str.substr(1).split("&");
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].startsWith(name + "=")) {
        result = arr[i].substr(name.length + 1);
        break;
      }
    }
  }
  return result;
}

function parseUrlArgumentInt(name) {
  let str = parseUrlArgument(name);
  let parsed = parseInt(str);
  if (isNaN(parsed)) {
    return 0;
  } else {
    return parsed;
  }
}

// ---------------------------------------------------------------------------
// Screen size synchronization
//
// One source of truth for the viewport: the CSS layout box of #canvas, its
// physical backing store (width/height * devicePixelRatio) and the size/DPR
// reported to the WASM game through update_screen_size are always derived
// from the same measurement. Every resize / fullscreen / visibility path
// funnels through the helpers below so that:
//   * the canvas fills the visible surface at every stable moment,
//   * the game's internal coordinate system matches the displayed picture
//     (the legacy fullscreen path sent a hardcoded dpr=1 with physical px,
//     which desynced rendering and input on HiDPI displays),
//   * bursts of resize events are coalesced to at most one game sync per
//     animation frame and redundant backing-store writes / WASM calls are
//     skipped, keeping continuous scaling and fullscreen toggling cheap.
// ---------------------------------------------------------------------------
var screenSync = {
  installed: false,
  keyListenerInstalled: false,
  rafHandle: 0,
  trailingTimer: 0,
  transitionTimer: 0,
  lastSyncedKey: "",
  contextLost: false,
};

function screenGetDpr() {
  var dpr = window.devicePixelRatio;
  if (!isFinite(dpr) || dpr <= 0) {
    return 1;
  }
  return dpr;
}

function screenGetTargetSize() {
  // While an element is fullscreen its box is the actual visible surface and
  // can differ from window.innerWidth/innerHeight (element fullscreen).
  var fsEl =
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.msFullscreenElement;
  if (fsEl && typeof fsEl.getBoundingClientRect === "function") {
    var fsRect = fsEl.getBoundingClientRect();
    if (fsRect.width > 1 && fsRect.height > 1) {
      return { width: Math.round(fsRect.width), height: Math.round(fsRect.height) };
    }
  }
  var w = window.innerWidth || document.documentElement.clientWidth || 1;
  var h = window.innerHeight || document.documentElement.clientHeight || 1;
  return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) };
}

// Write the measured viewport into the canvas CSS box, its backing store and
// the overlay layers. Cheap and idempotent; safe to call on every event.
function applyCanvasGeometry() {
  var canvas = document.getElementById("canvas");
  if (!canvas) {
    return null;
  }
  var target = screenGetTargetSize();
  var cssW = target.width;
  var cssH = target.height;
  var dpr = screenGetDpr();
  var backingW = Math.max(1, Math.round(cssW * dpr));
  var backingH = Math.max(1, Math.round(cssH * dpr));

  var border = document.getElementById("canvas_border");
  if (border) {
    border.style.marginTop = "0px";
  }
  var gradient = document.getElementById("gradient");
  var webViewContent = document.getElementById("webview_content");
  if (gradient) {
    gradient.style.left = "0px";
  }
  if (webViewContent) {
    webViewContent.style.left = "0px";
  }

  var layers = [canvas, gradient, webViewContent];
  for (var i = 0; i < layers.length; i++) {
    var el = layers[i];
    if (!el) {
      continue;
    }
    el.style.width = cssW + "px";
    el.style.height = cssH + "px";
    el.style.borderRadius = "0px";
  }

  // Assigning canvas.width/height resets the drawing buffer and GL viewport,
  // so only do it when the dimensions actually changed.
  if (canvas.width !== backingW) {
    canvas.width = backingW;
  }
  if (canvas.height !== backingH) {
    canvas.height = backingH;
  }

  return { cssW: cssW, cssH: cssH, dpr: dpr, backingW: canvas.width, backingH: canvas.height };
}

// Push the current geometry into the game. The arguments are exactly the
// physical backing-store size plus the real DPR (never a hardcoded value).
function syncGameScreenSize(force) {
  if (!gameStarted || !requestedCanvas || screenSync.contextLost) {
    return false;
  }
  if (typeof Module === "undefined" || !Module || typeof Module.ccall !== "function") {
    return false;
  }
  var canvas = document.getElementById("canvas");
  if (!canvas) {
    return false;
  }
  var dpr = screenGetDpr();
  var key = canvas.width + "x" + canvas.height + "@" + dpr;
  if (!force && key === screenSync.lastSyncedKey) {
    return true;
  }
  try {
    Module.ccall(
      "update_screen_size",
      "v",
      ["number", "number", "number"],
      [canvas.width, canvas.height, dpr]
    );
    screenSync.lastSyncedKey = key;
    updatedScreenSize = true;
    return true;
  } catch (err) {
    // The WASM runtime may not have finished initializing; the next event or
    // startGame() will retry. Never let a sync failure break the event loop.
    console.log("update_screen_size failed: " + err);
    return false;
  }
}

// Immediate full application (geometry + game sync). Used by startup and by
// lifecycle transitions that need the final size right away.
function applyScreenSize(informC, force) {
  var geo = applyCanvasGeometry();
  if (!geo) {
    return;
  }
  if (informC) {
    syncGameScreenSize(!!force);
  } else {
    // Geometry changed before the game started; force the first live sync.
    screenSync.lastSyncedKey = "";
  }
}

// Backward-compatible entry point used by DOMContentLoaded / startGame and by
// any external harness that still calls window.resizeCanvas(informC).
function resizeCanvas(informC) {
  applyScreenSize(!!informC, false);
}

// Coalesce a burst of geometry events into at most one game sync per frame,
// with a single trailing flush that guarantees the final size is delivered
// even when rAF is throttled (background tab) or events stop mid-frame.
function scheduleScreenSync() {
  applyCanvasGeometry(); // keep the visible DOM/backing geometry synchronous
  if (!screenSync.rafHandle) {
    if (typeof requestAnimationFrame === "function") {
      screenSync.rafHandle = requestAnimationFrame(function () {
        screenSync.rafHandle = 0;
        syncGameScreenSize(false);
      });
    } else {
      screenSync.rafHandle = setTimeout(function () {
        screenSync.rafHandle = 0;
        syncGameScreenSize(false);
      }, 16);
    }
  }
  if (screenSync.trailingTimer) {
    clearTimeout(screenSync.trailingTimer);
  }
  screenSync.trailingTimer = setTimeout(function () {
    screenSync.trailingTimer = 0;
    applyScreenSize(true, false);
  }, 120);
}

// Immediate reconciliation for tab return / bfcache restore / focus /
// context restore: apply now (forced) and schedule follow-up convergence for
// layout or fullscreen style settling a frame later.
function reconcileScreenSize() {
  if (screenSync.rafHandle) {
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(screenSync.rafHandle);
    } else {
      clearTimeout(screenSync.rafHandle);
    }
    screenSync.rafHandle = 0;
  }
  applyScreenSize(true, true);
  scheduleScreenSync();
  if (screenSync.transitionTimer) {
    clearTimeout(screenSync.transitionTimer);
  }
  screenSync.transitionTimer = setTimeout(function () {
    screenSync.transitionTimer = 0;
    applyScreenSize(true, true);
  }, 250);
}

// Fullscreen transitions can settle layout/style slightly after the event
// (including adjustments made by the emscripten fullscreen helpers).
function handleFullscreenChange() {
  scheduleScreenSync();
  if (screenSync.transitionTimer) {
    clearTimeout(screenSync.transitionTimer);
  }
  screenSync.transitionTimer = setTimeout(function () {
    screenSync.transitionTimer = 0;
    applyScreenSize(true, true);
  }, 300);
}

// Register every size/lifecycle listener exactly once.
function installScreenLifecycle() {
  if (screenSync.installed) {
    return;
  }
  screenSync.installed = true;

  window.addEventListener("resize", scheduleScreenSync, { passive: true });
  window.addEventListener(
    "orientationchange",
    function () {
      scheduleScreenSync();
      setTimeout(function () {
        applyScreenSize(true, true);
      }, 250);
    },
    { passive: true }
  );

  document.addEventListener("fullscreenchange", handleFullscreenChange, false);
  document.addEventListener("webkitfullscreenchange", handleFullscreenChange, false);
  document.addEventListener("MSFullscreenChange", handleFullscreenChange, false);

  // Restore from bfcache / page re-show (e.g. navigation or tab eviction).
  window.addEventListener("pageshow", function () {
    reconcileScreenSize();
  }, false);

  // Mobile viewport changes (URL bar show/hide, pinch zoom); no-op on desktop.
  if (
    window.visualViewport &&
    typeof window.visualViewport.addEventListener === "function"
  ) {
    window.visualViewport.addEventListener("resize", scheduleScreenSync, {
      passive: true,
    });
  }
}

function stopContextMenu(event) {
  event.preventDefault();
  return false;
}
var Module = {
  locateFile: function (path, prefix) {
    if (prefix == "") {
      return "" + path;
    }
    return prefix + path;
  },
  preRun: [
    function () {
      console.log("preRun() called");
    },
  ],
  postRun: [
    function () {
      console.log("postRun() called");
      // Single, guarded registration of all resize/fullscreen/visibility
      // size-synchronization paths (see screen sync helpers above).
      installScreenLifecycle();
      if (theDomLoaded) {
        resizeCanvas(true);
      }
      console.log("Registering keydown listener");
      if (!screenSync.keyListenerInstalled) {
        screenSync.keyListenerInstalled = true;
        window.addEventListener("keydown", (e) => {
          ccall("keydown_browser", "v", ["string"], [e.key]);
        });
      }
      postRunDone = true;
    },
  ],
  print: (function () {
    return function (text) {
      if (arguments.length > 1)
        text = Array.prototype.slice.call(arguments).join(" ");
      console.log(text);
    };
  })(),
  printErr: function (text) {
    if (arguments.length > 1)
      text = Array.prototype.slice.call(arguments).join(" ");
    console.error(text);
  },
  canvas: (function () {
    var canvas = document.getElementById("canvas");
    canvas.addEventListener(
      "webglcontextlost",
      function (e) {
        // Prevent the default so the browser can restore the context instead
        // of tearing it down permanently. Do not block with an alert: the
        // game must be able to recover without a page reload.
        console.warn("WebGL context lost; awaiting restoration");
        screenSync.contextLost = true;
        e.preventDefault();
      },
      false
    );
    canvas.addEventListener(
      "webglcontextrestored",
      function () {
        console.log("WebGL context restored; re-synchronizing screen size");
        screenSync.contextLost = false;
        // Let the GL runtime rebuild its state, then force the game to
        // re-read the canvas dimensions and resume the loop.
        requestAnimationFrame(function () {
          reconcileScreenSize();
        });
        try {
          if (gameStarted && Module && typeof Module.ccall === "function") {
            Module.ccall("app_resume", "v");
          }
        } catch (err) {
          console.log("app_resume after context restore failed: " + err);
        }
      },
      false
    );
    requestedCanvas = true;
    return canvas;
  })(),
  setStatus: function (text) {
    if (!Module.setStatus.last)
      Module.setStatus.last = {
        time: Date.now(),
        text: "",
      };
    if (text === Module.setStatus.last.text) return;
    var m = text.match(/([^(]+)\((\d+(\.\d+)?)\/(\d+)\)/);
    var now = Date.now();
    if (m && now - Module.setStatus.last.time < 30) return;
    Module.setStatus.last.time = now;
    Module.setStatus.last.text = text;
    if (m) {
      text = m[1];
      loadProgressFrac = parseInt(m[2]) / parseInt(m[4]);
    } else {
      loadProgressFrac = 1;
    }
    updateLoadProgress();
  },
  totalDependencies: 0,
  monitorRunDependencies: function (left) {
    this.totalDependencies = Math.max(this.totalDependencies, left);
  },
};
var notifications = [];
var webViewIframe = null;
var storedScripts = [];
var webviewDomLoaded = false;
async function isUrlFound(url) {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      cache: "no-cache",
    });
    return response.status === 200;
  } catch (error) {
    return false;
  }
}

function checkHintFileExist(src, li) {
  isUrlFound(src).then((found) => {
    if (found) {
      Module.ccall("hint_file_exists", "v", ["number"], [li]);
    }
  });
}

function postStored() {
  for (var i = 0; i < storedScripts.length; i++) {
    webViewIframe.contentWindow.postMessage("eval:" + storedScripts[i], "*");
  }
  storedScripts = [];
}

function onWebviewDomContentLoaded() {
  webviewDomLoaded = true;
  postStored();
}

function webViewPostMessage(message) {
  Module.ccall("app_webview_message", "v", ["string"], [message]);
}

function webViewError(type, message) {
  webViewPostMessage(`error|${type}|${message}`);
}

function webViewClose() {
  try {
    var content = document.getElementById("webview_content");
    content.style.display = "none";
    if (content.contains(webViewIframe)) {
      webviewDomLoaded = false;
      webViewIframe.contentWindow.removeEventListener(
        "DOMContentLoaded",
        onWebviewDomContentLoaded
      );
      content.removeChild(webViewIframe);
    }
    setTimeout(function () {
      Module.ccall("set_game_focus", "v", ["number"], [true]);
    }, 100);
  } catch (err) {
    webViewError("unknown", err);
  }
}

function webViewOpen(path) {
  try {
    let arr = readLocalFile(path);
    let html = new TextDecoder("utf-8").decode(arr);
    if (webViewIframe == null) {
      window.onmessage = function (e) {
        webViewPostMessage(e.data);
      };
    }
    html = html.replace("common.js", `webapp/view_common.js`);
    html = html.replace("common.css", `webapp/view_common.css`);
    var content = document.getElementById("webview_content");
    content.style.display = "block";
    webViewIframe = document.createElement("iframe");
    webViewIframe.classList.add("webview");
    webViewIframe.allowtransparency = true;
    content.appendChild(webViewIframe);
    webViewIframe.contentWindow.document.open();
    webviewDomLoaded = false;
    webViewIframe.contentWindow.addEventListener(
      "DOMContentLoaded",
      onWebviewDomContentLoaded
    );
    webViewIframe.contentWindow.document.write(html);
    webViewIframe.contentWindow.document.close();
  } catch (err) {
    webViewError("unknown", err);
  }
}

function webViewExecuteJS(jsString) {
  try {
    if (!webviewDomLoaded) {
      storedScripts.push(jsString);
    } else {
      webViewIframe.contentWindow.postMessage("eval:" + jsString, "*");
    }
  } catch (err) {
    webViewError("unknown", err);
  }
}

function getHostname() {
  let hostname = window.location.hostname.split(":")[0];
  let lengthBytes = lengthBytesUTF8(hostname) + 1;
  let stringOnWasmHeap = _malloc(lengthBytes);
  stringToUTF8(hostname, stringOnWasmHeap, lengthBytes);
  return stringOnWasmHeap;
}

function parseUrlArgumentString(name) {
  let str = parseUrlArgument(name);
  let lengthBytes = lengthBytesUTF8(str) + 1;
  let stringOnWasmHeap = _malloc(lengthBytes);
  stringToUTF8(str, stringOnWasmHeap, lengthBytes);
  return stringOnWasmHeap;
}

function writeLocalFile(buffer, pathDevice) {
  let arr = new Uint8Array(buffer);
  let stream = FS.open(pathDevice, "w");
  FS.write(stream, arr, 0, arr.length, 0);
  FS.close(stream);
}

function readLocalFile(path) {
  let stream = FS.open(path, "r");
  FS.llseek(stream, 0, 2);
  let fileSize = stream.position;
  FS.llseek(stream, 0, 0);
  let buf = new Uint8Array(fileSize);
  FS.read(stream, buf, 0, fileSize, 0);
  FS.close(stream);
  return buf;
}

function resizeModal(modal, modalContent, maxWidth) {
  let iw = window.innerWidth;
  let ih = window.innerHeight;
  let top = Math.min(0.15 * ih, 100);
  let w = Math.min(iw, maxWidth);
  modal.style.display = "block";
  modalContent.style.width = w + "px";
  modal.style.paddingTop = top + "px";
  return w;
}

function fetchUrl(url, id, useToken) {}

function adInit() {
  setTimeout(() => Module.ccall("ad_on_inited", "v"), 100);
}

function firebasePause() {}

function firebaseResume() {}

function adInterstitialLoad() {
  setTimeout(
    () => Module.ccall("ad_interstitial_on_loaded", "v", ["number"], [1]),
    100
  );
}

function adInterstitialShow() {
  Module.ccall("ad_interstitial_on_showed", "v", ["number"], [1]);
}

function adRewardedLoad() {
  setTimeout(
    () => Module.ccall("ad_rewarded_on_loaded", "v", ["number"], [1]),
    100
  );
}

function adRewardedShow() {
  pokiEnsureStop();
  Module.ccall("ad_rewarded_on_reward", "v");
  Module.ccall("ad_rewarded_on_showed", "v", ["number"], [true]);
}

function firebaseDeinit() {}

function currentTimeSecondsRound() {
  return Math.round(Date.now() / 1000);
}
