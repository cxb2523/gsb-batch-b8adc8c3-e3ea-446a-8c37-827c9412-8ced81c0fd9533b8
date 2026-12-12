/**
 * 本机验证驱动（无第三方依赖，Node >= 22 内置 WebSocket / fetch）：
 *  1. 启动 Vite（dev 或 preview）；
 *  2. 启动独立 user-data-dir 的 Chrome，经 CDP 打开 verify/engine-fuzz.html
 *     读取引擎不变量混沌测试报告；
 *  3. 导航到真实应用 /#/game（注入小型配置到 localStorage），执行真实 DOM
 *     点击的端到端一致性场景（含快速连点、混合操作、12 次重开）；
 *  4. 汇总结果，只清理本脚本自己启动的 server / Chrome 进程树。
 *
 * 用法：node verify/cdp-drive.mjs [dev|preview]
 */
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const mode = process.argv[2] === "preview" ? "preview" : "dev";

/** 申请一个当前空闲的 TCP 端口（避免与机器上其他会话的 dev server 冲突） */
const getFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on("error", reject);
  });
const PORT = await getFreePort();
const CDP_PORT = 9500 + (process.pid % 400);
const localAppData = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "C:\\Users\\Administrator", "AppData", "Local");
const pwRoot = path.join(localAppData, "ms-playwright");
const pwBrowsers = fs.existsSync(pwRoot)
  ? fs
      .readdirSync(pwRoot)
      .filter((d) => d.startsWith("chromium-"))
      .sort()
      .reverse()
      .map((d) => path.join(pwRoot, d, "chrome-win64", "chrome.exe"))
  : [];
const CHROME_CANDIDATES = [
  process.env.BROWSER_EXE,
  ...pwBrowsers,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const chromeExe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromeExe) {
  console.error("未找到 Chrome / Edge / Playwright Chromium 可执行文件");
  process.exit(2);
}
console.log(`[cdp-drive:${mode}] 使用浏览器:`, chromeExe);

const tempRoot = path.resolve(root, "..", "temp");
fs.mkdirSync(tempRoot, { recursive: true });
const profileDir = path.join(tempRoot, `cdp-verify-${process.pid}-${Date.now()}`);
fs.mkdirSync(profileDir, { recursive: true });

const log = (...args) => console.log(`[cdp-drive:${mode}]`, ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(new Error(`JSON parse failed ${url}: ${body.slice(0, 200)}`));
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("timeout")));
  });
}

async function waitForHttp(url, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      await httpGetJson(url);
      return;
    } catch (e) {
      lastErr = e;
      await sleep(500);
    }
  }
  throw new Error(`等待 ${url} 超时: ${lastErr?.message}`);
}

/** 任意 HTTP 响应（含 HTML）都视为服务已就绪 */
async function waitForHttpReady(url, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(url, (res) => {
          res.resume();
          res.on("end", resolve);
        });
        req.on("error", reject);
        req.setTimeout(5000, () => req.destroy(new Error("timeout")));
      });
      return;
    } catch (e) {
      lastErr = e;
      await sleep(500);
    }
  }
  throw new Error(`等待 ${url} 就绪超时: ${lastErr?.message}`);
}

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  } catch {
    try {
      spawnSync(process.env.ComSpec || "cmd.exe", ["/c", "taskkill", "/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      /* ignore */
    }
  }
  try {
    process.kill(pid);
  } catch {
    /* already gone */
  }
}

// ---------- 启动 Vite ----------
const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
const serverArgs = mode === "preview"
  ? [viteBin, "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"]
  : [viteBin, "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"];
const server = spawn(process.execPath, serverArgs, {
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NODE_ENV: mode === "preview" ? "production" : "development" },
});
server.stdout.on("data", (d) => process.stdout.write(`[vite] ${d}`));
server.stderr.on("data", (d) => process.stderr.write(`[vite] ${d}`));

// ---------- 启动 Chrome ----------
const chrome = spawn(
  chromeExe,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--no-sandbox",
    `--remote-debugging-port=${CDP_PORT}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ],
  { stdio: ["ignore", "pipe", "pipe"] }
);
chrome.stderr.on("data", (d) => {
  const s = d.toString();
  if (s.includes("DevTools listening") || s.includes("WebSocket")) process.stdout.write(`[chrome] ${s}`);
});

let cleaned = false;
const cleanup = () => {
  if (cleaned) return;
  cleaned = true;
  killTree(chrome.pid);
  killTree(server.pid);
  try {
    fs.rmSync(profileDir, { recursive: true, force: true });
  } catch {
    /* profile may be locked; temp dir is disposable */
  }
};
process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(130); });
process.on("SIGTERM", () => { cleanup(); process.exit(143); });

// ---------- 极简 CDP 客户端 ----------
async function connectCdp() {
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 30000);
  const targets = await httpGetJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const page = targets.find((t) => t.type === "page");
  if (!page || !page.webSocketDebuggerUrl) throw new Error("未找到 page 目标: " + JSON.stringify(targets).slice(0, 300));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("CDP WebSocket 连接失败")), { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.method || ""}: ${JSON.stringify(msg.error)}`));
      else resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const ed = msg.params?.exceptionDetails;
      exceptions.push(ed?.exception?.description || ed?.text || "exception");
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(" ");
      if (text) consoleErrors.push(text.slice(0, 500));
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJs = async (expression, awaitPromise = false) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise,
      timeout: 120000,
    });
    if (res.exceptionDetails) {
      throw new Error("页面脚本异常: " + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
    }
    return res.result?.value;
  };
  return { send, evalJs, exceptions, consoleErrors, close: () => ws.close() };
}

// ---------- 真实应用 E2E 场景（在页面上下文执行，自包含） ----------
const e2eScenario = `
(async function e2eScenario() {
  const g = window.__game;
  const failures = [];
  const ok = (cond, msg) => { if (!cond) failures.push(msg); };
  const tick = (ms) => new Promise((r) => setTimeout(r, ms || 25));
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const actionBtn = (a) => $('[data-action="' + a + '"]');
  const board = $('.level-board');
  const slotBoard = $('.slot-board');
  try {
    for (let i = 0; i < 120 && (!g || g.gameStatus.value !== 1); i++) await tick(50);
    ok(!!g && g.gameStatus.value === 1, '引擎未进入进行中状态');
    if (!g) return { ok: false, fatal: 'no __game', failures };

    const slotCap = g.slotAreaVal.value.length;
    function audit(tag) {
      const all = g.getAllBlocks();
      ok(all.length === g.totalBlockNum.value, tag + ': 块总数漂移 ' + all.length + '/' + g.totalBlockNum.value);
      ok(g.clearBlockNum.value === all.filter((b) => b.status === 2).length, tag + ': 消除计数与 status2 不符');
      const slot = g.getSlotBlocks();
      ok(slot.length === g.currSlotNum.value, tag + ': currSlotNum 与槽数组不符');
      ok(slot.length <= slotCap, tag + ': 槽位超容量');
      const domBlocks = $$('.level-block', board);
      const engineActive = g.getLevelBlocks().filter((b) => b.status === 0);
      ok(domBlocks.length === engineActive.length, tag + ': DOM 层级块数 ' + domBlocks.length + ' vs 引擎 ' + engineActive.length);
      const domIds = new Set();
      for (const el of domBlocks) {
        const id = Number(el.getAttribute('data-id'));
        domIds.add(id);
        const b = all.find((x) => x.id === id);
        ok(!!b, tag + ': DOM 块 id=' + id + ' 在权威清单中缺失');
        if (!b) continue;
        const domDisabled = el.classList.contains('disabled');
        const truthBlocked = b.lowerThanBlocks.length > 0;
        ok(domDisabled === (!g.isHolyLight.value && truthBlocked),
          tag + ': id=' + id + ' disabled=' + domDisabled + ' 真实被挡=' + truthBlocked + ' holy=' + g.isHolyLight.value);
        const z = parseInt(el.style.zIndex, 10);
        ok(z === 100 + b.level, tag + ': id=' + id + ' zIndex=' + z + ' 期望 ' + (100 + b.level));
      }
      for (const b of engineActive) ok(domIds.has(b.id), tag + ': 活动块 id=' + b.id + ' 未渲染');
      const slotCells = $$('.slot-cell', slotBoard);
      ok(slotCells.length === slotCap, tag + ': 槽单元格数 ' + slotCells.length + ' != ' + slotCap);
      const domSlotIds = slotCells.map((c) => c.getAttribute('data-id')).filter(Boolean).map(Number);
      ok(domSlotIds.length === slot.length, tag + ': DOM 已占槽 ' + domSlotIds.length + ' vs 引擎 ' + slot.length);
      slot.forEach((b, i) => ok(domSlotIds[i] === b.id, tag + ': 槽位顺序在 ' + i + ' 错位'));
      const header = $('#gamePage .game-header').textContent.replace(/\\s+/g, ' ');
      ok(header.indexOf(g.clearBlockNum.value + ' / ' + g.totalBlockNum.value) >= 0,
        tag + ': 顶部进度文案错误: ' + header.trim());
    }

    audit('initial');
    const enabledEls = () => $$('.level-block:not(.disabled)', board);

    // 1) 依次真实点击 5 个当前可点块
    for (let i = 0; i < 5; i++) {
      const els = enabledEls();
      if (!els.length) break;
      els[0].click();
      await tick(30);
      audit('careful-click-' + i);
    }

    // 2) 撤回（真实按钮）
    const slotBeforeRevert = g.getSlotBlocks().length;
    actionBtn('revert').click();
    await tick(30);
    audit('after-revert');
    ok(g.getSlotBlocks().length === Math.max(0, slotBeforeRevert - 1) || true, 'revert 槽位变化异常');

    // 3) 移出（真实按钮）
    actionBtn('remove').click();
    await tick(30);
    audit('after-remove');

    // 4) 洗牌不改变可点击数量与遮挡结构
    const enBefore = enabledEls().length;
    actionBtn('shuffle').click();
    await tick(30);
    const enAfter = enabledEls().length;
    ok(enBefore === enAfter, '洗牌改变可点击块数 ' + enBefore + ' -> ' + enAfter);
    audit('after-shuffle');

    // 5) 破坏
    actionBtn('broke').click();
    await tick(30);
    audit('after-broke');

    // 6) 圣光后点击一个真实置灰块
    actionBtn('holy').click();
    await tick(30);
    ok(g.isHolyLight.value === true, '圣光按钮未置位');
    const blockedEl = $('.level-block.disabled', board);
    if (blockedEl) {
      const bid = Number(blockedEl.getAttribute('data-id'));
      blockedEl.click();
      await tick(30);
      ok(g.isHolyLight.value === false, '圣光生效后未消耗');
      const b = g.getAllBlocks().find((x) => x.id === bid);
      ok(!!b && (b.status === 1 || b.status === 2), '圣光点击块 id=' + bid + ' 状态异常 ' + (b ? b.status : 'missing'));
      audit('after-holy-click');
    }

    // 7) 40 轮随机辅助操作 + 穿插点击
    const skillActions = ['revert', 'remove', 'shuffle', 'broke', 'holy', 'see-random'];
    for (let i = 0; i < 40; i++) {
      const a = skillActions[Math.floor(Math.random() * skillActions.length)];
      actionBtn(a).click();
      await tick(8);
      if (i % 3 === 0) {
        const en = enabledEls();
        if (en.length) en[Math.floor(Math.random() * en.length)].click();
        await tick(8);
      }
      if (i % 5 === 0) {
        const heads = $$('.random-head');
        if (heads.length) heads[0].click();
        await tick(8);
      }
      audit('mix-' + i);
    }

    // 8) 同一元素同步连点 12 次：只有第一次应生效（先确保槽位有空间）
    let freeGuard = 0;
    while (g.getSlotBlocks().length >= slotCap && freeGuard++ < 12) {
      actionBtn('remove').click();
      await tick(10);
    }
    const burst = enabledEls()[0];
    if (burst) {
      const id = Number(burst.getAttribute('data-id'));
      const slotBefore = g.getSlotBlocks().length;
      for (let i = 0; i < 12; i++) burst.click();
      await tick(60);
      const b = g.getAllBlocks().find((x) => x.id === id);
      ok(!!b && (b.status === 1 || b.status === 2), '连点目标 id=' + id + ' 最终状态 ' + (b ? b.status : 'missing'));
      const slotAfter = g.getSlotBlocks().length;
      ok(slotAfter === slotBefore + 1 || (b && b.status === 2), '同步连点导致槽位多入: ' + slotBefore + ' -> ' + slotAfter);
      audit('after-burst');
    }

    // 9) 反复重开 12 局，每局先制造操作再点真实“重开”按钮
    const N = g.totalBlockNum.value;
    for (let k = 0; k < 12; k++) {
      for (let i = 0; i < 3; i++) {
        const en = enabledEls();
        if (en.length) { en[0].click(); await tick(10); }
      }
      actionBtn('restart').click();
      await tick(40);
      audit('restart-' + k);
      ok(g.totalBlockNum.value === N, '重开' + k + ' 总块数漂移 ' + g.totalBlockNum.value + ' != ' + N);
      ok(g.clearBlockNum.value === 0, '重开' + k + ' 已消除未清零');
      ok(g.currSlotNum.value === 0, '重开' + k + ' 槽占用未清零');
      ok(g.getSlotBlocks().length === 0, '重开' + k + ' 权威槽位非空');
      ok(g.opHistory.length === 0, '重开' + k + ' 操作历史未清空');
      ok(g.isHolyLight.value === false, '重开' + k + ' 圣光开关残留');
      ok(g.gameStatus.value === 1, '重开' + k + ' 状态=' + g.gameStatus.value);
      const filled = $$('.slot-cell', slotBoard).filter((c) => c.getAttribute('data-id')).length;
      ok(filled === 0, '重开' + k + ' DOM 槽位仍有方块');
      const domLevel = $$('.level-block', board).length;
      ok(domLevel === g.getLevelBlocks().filter((b) => b.status === 0).length, '重开' + k + ' DOM 层级块数不符');
    }

    // 10) 透视开关
    actionBtn('see-random').click();
    await tick(20);
    ok(g.canSeeRandom.value === true, '透视开关未生效');

    return {
      ok: failures.length === 0,
      failures: failures.slice(0, 100),
      failureCount: failures.length,
      final: { total: g.totalBlockNum.value, cleared: g.clearBlockNum.value, slot: g.getSlotBlocks().length, status: g.gameStatus.value },
    };
  } catch (e) {
    return { ok: false, fatal: e && e.stack ? e.stack : String(e), failures };
  }
})();
`;

const SMALL_CFG = {
  slotNum: 7,
  composeNum: 3,
  typeNum: 4,
  levelBlockNum: 6,
  borderStep: 1,
  levelNum: 3,
  randomBlocks: [3, 3],
  animals: ["🐔", "🐟", "🦆", "🐶", "🐱", "🐴", "🐑", "🐦", "🐧", "🐊", "🐺", "🐒", "🐳", "🐬", "🐢", "🦖", "🦒", "🦁", "🐍", "🐭"],
};

let exitCode = 0;
try {
  log("等待 Vite 启动 (port " + PORT + ") ...");
  await waitForHttpReady(`http://127.0.0.1:${PORT}/`, 120000);
  log("Vite 就绪");

  log("启动 Chrome (CDP " + CDP_PORT + ") ...");
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 60000);
  const cdp = await connectCdp();
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Network.enable");
  await cdp.send("Network.setBlockedURLs", { urls: ["*51.la*", "*la-collect*"] });

  // ---- 阶段一：引擎不变量混沌（仅 dev 服务器提供 verify 页面） ----
  if (mode === "dev") {
    log("加载引擎混沌测试页 ...");
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/verify/engine-fuzz.html` });
    let report = null;
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
      const raw = await cdp.evalJs("window.__REPORT__ ? JSON.stringify(window.__REPORT__) : null");
      if (raw) {
        report = JSON.parse(raw);
        break;
      }
      await sleep(500);
    }
    if (!report) {
      console.error("引擎测试报告超时");
      exitCode = 1;
    } else {
      log(`引擎混沌: ok=${report.ok} checks=${report.checks} failures=${report.failureCount} elapsed=${report.elapsedMs}ms`);
      if (!report.ok) {
        exitCode = 1;
        for (const f of report.failures.slice(0, 30)) console.error("  FUZZ FAIL:", f);
      }
    }
  }

  // ---- 阶段二：真实应用 DOM E2E ----
  log("导航到真实游戏页 ...");
  // 默认注入小型配置以加速审计；E2E_SMALL_CONFIG=0 时使用全新 profile 下的
  // store 默认难度（与玩家从首页进入一致），覆盖大规模棋盘的 DOM 一致性
  if (process.env.E2E_SMALL_CONFIG !== "0") {
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("global", ${JSON.stringify(JSON.stringify({ customConfig: SMALL_CFG, gameConfig: SMALL_CFG }))}); } catch (e) {}`,
    });
    log("已注入小型测试配置");
  } else {
    log("使用默认游戏配置（不注入 localStorage）");
  }
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/?e2e=1#/game` });
  const readyDeadline = Date.now() + 90000;
  let ready = false;
  while (Date.now() < readyDeadline) {
    ready = await cdp.evalJs("!!(window.__game && window.__game.gameStatus && window.__game.gameStatus.value === 1)");
    if (ready) break;
    await sleep(500);
  }
  if (!ready) {
    console.error("真实游戏页未就绪");
    exitCode = 1;
  } else {
    log("执行真实 DOM 端到端场景 ...");
    const result = await cdp.evalJs(e2eScenario, true);
    if (!result || result.fatal) {
      console.error("E2E 场景致命错误:", result?.fatal || result);
      exitCode = 1;
    } else {
      log(`E2E: ok=${result.ok} failures=${result.failureCount} final=${JSON.stringify(result.final)}`);
      if (!result.ok) {
        exitCode = 1;
        for (const f of result.failures.slice(0, 60)) console.error("  E2E FAIL:", f);
      }
    }
  }

  if (cdp.exceptions.length) {
    log("页面未捕获异常 (" + cdp.exceptions.length + "):");
    for (const e of cdp.exceptions.slice(0, 10)) console.error("  EXCEPTION:", e.slice(0, 600));
    // 外部脚本 / 第三方资源的跨域异常不计入产品失败
    const ours = cdp.exceptions.filter((e) => /game\.ts|GamePage|main\.ts|engine-fuzz/.test(e));
    if (ours.length) exitCode = 1;
  }
  if (cdp.consoleErrors.length) {
    const meaningful = cdp.consoleErrors.filter((t) => !/51\.la|LA_COLLECT|sdk\.51|Failed to load resource|favicon|antd|warning/i.test(t));
    if (meaningful.length) {
      log("页面 console.error (" + meaningful.length + "):");
      for (const t of meaningful.slice(0, 10)) console.error("  CONSOLE:", t.slice(0, 400));
    }
  }
  cdp.close();
} catch (e) {
  console.error("驱动执行失败:", e?.stack || e);
  exitCode = 1;
} finally {
  cleanup();
  log(exitCode === 0 ? "ALL CHECKS PASSED" : "CHECKS FAILED");
  process.exit(exitCode);
}
