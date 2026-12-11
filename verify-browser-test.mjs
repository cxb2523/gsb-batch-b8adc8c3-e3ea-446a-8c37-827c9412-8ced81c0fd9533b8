/**
 * 真实浏览器回合时序自测（由 browser-test.html 加载，页面 DOM 与 index.html 完全一致）
 * 结果写入 #bt-out 与 document.title，供 headless --dump-dom 读取
 */
import * as THREE from 'three';
import { GAME } from '/src/config.js';
import { Game } from '/src/main.js';

const results = [];
const ok = (c, m) => results.push({ pass: !!c, msg: m });
window.addEventListener('error', (e) => ok(false, 'window error: ' + e.message));
window.addEventListener('unhandledrejection', (e) => ok(false, 'promise: ' + (e.reason?.message || e.reason)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  try {
    const game = new Game();
    window.__game = game;
    ok(!!game, 'Game 已启动（真实 WebGL 渲染器）');

    game.mode = 'local'; game.demo = null; game._cycleLeft = 0;
    game.startMatch(0, 1);
    ok(game.subPhase === 'intro' && game.round === 1, '开局 intro / ROUND 1');
    ok(game.timer === GAME.roundTime, '计时器初始 ' + GAME.roundTime);

    // ---- 开场 → live ----
    for (let i = 0; i < 200 && game.subPhase === 'intro'; i++) await sleep(16);
    ok(game.subPhase === 'live', '自动进入 live 可操作阶段');
    ok(game.timer < GAME.roundTime, 'live 后计时递减: ' + game.timer.toFixed(1));

    // ---- KO → 慢动作 → roundend → 下一回合 ----
    const f1 = game.fighters[0], f2 = game.fighters[1];
    f2.hp = 1;
    const atk = { id: 'lp', startup: 0, active: 0.2, recovery: 0.2, damage: 100, hitstun: 0.3, blockstun: 0.2, knockback: 5, hitR: 9, limb: 'body' };
    game.world.tryHit(f1, atk, {});
    ok(f2.state === 'ko', 'P2 被 KO');
    game._onKO();
    ok(game.subPhase === 'koSlow' && Math.abs(game.world.timeScale - GAME.slowmoKO) < 1e-6, '进入 KO 慢动作 timeScale=' + GAME.slowmoKO);
    for (let i = 0; i < 200 && game.subPhase === 'koSlow'; i++) await sleep(16);
    ok(game.subPhase === 'roundend', '慢动作结束进入 roundend');
    ok(game.world.timeScale === 1, 'timeScale 恢复 1');
    ok(game.score[0] === 1, 'P1 得 1 分');
    for (let i = 0; i < 300 && game.round === 1; i++) await sleep(16);
    ok(game.round === 2 && game.subPhase === 'intro', '进入第 2 回合 intro');
    ok(f1.hp === f1.maxHp && f2.hp === f2.maxHp, '新回合血量回满');
    ok(f1.iframes === 0 && f2.dodgeCooldown === 0 && f1.buffered === null, '瞬态状态清零（iframes/CD/buffer）');
    ok(game.fcam.shake === 0 && game.fcam.zoomPunch === 0, '相机震动/变焦归零');

    // ---- 打满整场 ----
    for (let i = 0; i < 200 && game.subPhase !== 'live'; i++) await sleep(16);
    game.fighters[1].hp = 1;
    game.world.tryHit(game.fighters[0], atk, {});
    if (game.fighters[1].state === 'ko') game._onKO();
    for (let i = 0; i < 600 && game.phase !== 'result'; i++) await sleep(16);
    ok(game.phase === 'result', '两胜后进入 result');
    ok(JSON.stringify(game.score) === '[2,0]', '比分 2-0: ' + JSON.stringify(game.score));

    // ---- 重赛 ----
    const seqBefore = game._matchSeq;
    game._restartMatch();
    ok(game._matchSeq === seqBefore + 1, '重赛比赛纪元 +1');
    ok(game.round === 1 && game.subPhase === 'intro' && JSON.stringify(game.score) === '[0,0]', '重赛回 ROUND 1 intro、比分清零');
    ok(game.fx.particles.length === 0, '重赛无粒子残留');
    ok(document.getElementById('announce-text').textContent === 'ROUND 1', '重赛公告 ROUND 1（无旧回合残留）');

    // ---- 多局重赛资源压力 ----
    for (let n = 0; n < 3; n++) {
      for (let k = 0; k < 40; k++) game.fx.sparks(new THREE.Vector3(0, 1, 0), 0xffffff, 14, 6);
      game.fcam.addShake(0.9); game.fx.flash(0.5);
      game.startMatch(0, 1);
    }
    ok(game.fx.particles.length === 0, '3 次重赛后粒子清空');
    ok(game.fcam.shake === 0, '相机平静');
    ok(game.fx.flashEl.style.opacity === '0', '无闪白残留');

    // ---- 回菜单 ----
    game.exitToTitle();
    ok(game.phase === 'title' && game.fighters.length === 0, '回菜单并拆除斗士');
    ok(document.getElementById('announce-text').style.opacity === '0', '公告撤下');

    await sleep(300);
  } catch (e) {
    ok(false, '测试异常: ' + (e.stack || e.message));
  }

  const failed = results.filter((r) => !r.pass);
  const title = failed.length ? `bt-fail-${failed.length}` : 'bt-pass';
  document.title = title;
  const out = document.getElementById('bt-out');
  if (out) out.textContent = title + '\n' + results.map((r) => (r.pass ? 'PASS ' : 'FAIL ') + r.msg).join('\n');
}

run();
