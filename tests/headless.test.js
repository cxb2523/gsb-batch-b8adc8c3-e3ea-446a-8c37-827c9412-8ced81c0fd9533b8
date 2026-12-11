/* =====================================================================
   tests/headless.test.js —— 无浏览器回归测试
   覆盖同一条业务链：有丝分裂 / 全场回溯 / 召唤物 / 胜负判定 / 尸体压缩 / 跨局残留

   运行：node tests/headless.test.js        （零依赖，Node ≥ 18）

   原理：js/engine.js、mechanics/*.js、maps/*.js、characters/*.js 都是无模块的
   经典脚本，这里用最小浏览器 stub + vm 把它们按 index.html 的加载顺序拼起来跑，
   再直接驱动引擎内部函数做断言。
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');

/* ---------- 最小浏览器环境 stub（引擎只在 draw/界面里碰 DOM，测试不走那些路径） ---------- */
const ctxStub = new Proxy({}, { get: () => (() => ctxStub), set: () => true });
function makeEl(){
  return { style:{}, width:400, height:620, textContent:'', innerHTML:'', value:'',
           checked:false, disabled:false, className:'',
           getContext:() => ctxStub, appendChild(){}, addEventListener(){} };
}
const sharedEl = makeEl();
const sandbox = {
  console, JSON, Math, Date, Set, Map, Promise,
  performance: { now: () => Date.now() },
  setTimeout: () => 0, clearTimeout(){},
  requestAnimationFrame: () => 0, cancelAnimationFrame(){},
  localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
  document: {
    querySelector: () => sharedEl,
    querySelectorAll: () => [],
    createElement: () => makeEl(),
    addEventListener(){},
  },
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);

/* ---------- 按 manifest 顺序拼装全部游戏脚本 ---------- */
vm.runInContext(fs.readFileSync(path.join(ROOT, 'manifest.js'), 'utf8'), sandbox, { filename: 'manifest.js' });
const G = sandbox.GAME;
const files = ['js/emblems.js', 'js/engine.js',
  ...G.mechanics.map(n => 'mechanics/' + n + '.js'),
  ...G.maps.map(n => 'maps/' + n + '.js'),
  ...G.characters.map(n => 'characters/' + n + '.js')];

// 暴露引擎内部，供测试驱动
const epilogue = `
;function __reset(){ fighters=[]; projectiles=[]; swords=[]; explosions=[]; meteors=[];
  bullets=[]; bolts=[]; pendingSpawns=[]; battleT=0; headless=true; running=true; }
;function __flush(){ if(pendingSpawns.length){ for(const u of pendingSpawns) fighters.push(u); pendingSpawns=[]; } }
;globalThis.__T = {
  Fighter, ROSTER, SKILLS, MECH, MAPS, cicadaRewind,
  hurt, update, checkEnd, teamAlive, tryWipeSave, runHeadlessMatch,
  __reset, __flush,
  get fighters(){ return fighters; },   set fighters(v){ fighters=v; },
  get teams(){ return teams; },         set teams(v){ teams=v; },
  get running(){ return running; },     set running(v){ running=v; },
  get headless(){ return headless; },   set headless(v){ headless=v; },
  get battleT(){ return battleT; },     set battleT(v){ battleT=v; },
  get STATS(){ return STATS; },
};`;
const src = files.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n;\n') + epilogue;
vm.runInContext(src, sandbox, { filename: 'bundle.js' });
const T = sandbox.__T;

/* ---------- 测试小框架 ---------- */
let failures = 0;
function ok(cond, msg){
  if(cond) console.log('  ✓ ' + msg);
  else { failures++; console.error('  ✗ ' + msg); }
}
function section(s){ console.log('\n[' + s + ']'); }
const hero = id => T.ROSTER.find(c => c.id === id);
const DT = 0.016;
// 不会动、不会还手的木桩
function dummy(team, x, y){
  const d = new T.Fighter(hero('jishi'), team, x, y);
  d.contact = 0; d.speed = 0; d.vx = 0; d.vy = 0;
  return d;
}
const cellsOf = col => T.fighters.filter(u => u.alive() && u.colony === col);
const colonyHp = col => cellsOf(col).reduce((s, u) => s + u.hp, 0);

/* =====================================================================
   1) 分裂：菌落进度共享、血量守恒、节奏不错乱
   ===================================================================== */
section('分裂：继承 / 守恒 / 失败不耗次数');
{
  T.__reset();
  const a = new T.Fighter(hero('drcell'), 'L', 100, 100);
  T.fighters = [a, dummy('R', 320, 500)];
  const col = a.colony, MAX = 280;

  T.hurt(a, 60); T.__flush();                       // step = 0.20×280 = 56 → 分裂 1 次
  ok(cellsOf(col).length === 2, '累计掉血跨档后分裂出第 2 个细胞');
  ok(col.splitsUsed === 1, '分裂次数记为 1');
  ok(Math.abs(colonyHp(col) - (MAX - 60)) < 1e-6, '分裂前后菌落总血守恒（=初始血-已受伤）');
  const newborn = cellsOf(col).find(u => u !== a);
  ok(newborn && newborn.colony === col, '新细胞继承同一个菌落对象（共享累计伤害进度）');

  T.hurt(newborn, 60); T.__flush();                 // dmg=120 ≥ 2×56 → 再分裂
  ok(col.splitsUsed === 2 && cellsOf(col).length === 3, '菌落进度延续：第 2 档继续分裂');
  ok(Math.abs(colonyHp(col) - (MAX - 120)) < 1e-6, '再次分裂后总血仍守恒');

  // 全员残血（< dieHp）时：分裂不发生，且次数不被空气吃掉
  for(const u of cellsOf(col)) u.hp = 1;
  T.hurt(cellsOf(col)[0], 60); T.__flush();         // dmg=180 ≥ 3×56，但分不出来
  ok(col.splitsUsed === 2, '分裂未发生时 splitsUsed 不增加（额度不被浪费）');
  ok(col.dmg === 180, '累计伤害继续累积，不清零');

  // 腾出条件后：按已达成的档位补分裂
  const rich = cellsOf(col)[0]; rich.hp = 100;
  T.hurt(rich, 1); T.__flush();                     // dmg=181 ≥ 3×56 → 补分裂
  ok(col.splitsUsed === 3 && cellsOf(col).length === 3, '有条件后按档位补分裂，次数正确延续');
  // 直接压硬上限：额度放大到 20 次，连续受伤/细胞死亡/单次跨多档都不能突破 cap=8，
  // 且每次 splitsUsed 增加都对应一个真实出生的细胞（不变量：存活细胞 ≤ 1 + 已分裂次数）
  T.__reset();
  const b = new T.Fighter(hero('drcell'), 'L', 100, 100);
  b.mechP = { splitFrac: 0.05, maxSplits: 20, cap: 8, dieHp: 2, repel: 150 };
  b.colony.maxSplits = 20; b.colony.step = 0.05 * b.maxHp;   // step = 14
  T.fighters = [b, dummy('R', 320, 500)];
  const col2 = b.colony;
  let capOk = true, noPhantom = true;
  for(let i = 0; i < 20; i++){
    const cs = cellsOf(col2); T.hurt(cs[cs.length - 1], 7); T.__flush();
    if(cellsOf(col2).length > 8) capOk = false;
    if(cellsOf(col2).length > 1 + col2.splitsUsed) noPhantom = false;
  }
  ok(cellsOf(col2).length === 8, '连续受伤后分裂到满员（8 个细胞）');
  ok(capOk, '任何时刻并存细胞数都不超硬上限 8（含单次伤害跨多档）');
  ok(noPhantom, 'splitsUsed 与真实出生的细胞一一对应（无空耗、无超生）');
  ok(col2.splitsUsed <= col2.maxSplits, '分裂次数全程不超过 maxSplits');
}

/* =====================================================================
   2) 回溯：细胞数量、各自血量与菌落进度回到同一时刻
   ===================================================================== */
section('回溯：细胞状态与菌落进度一起回滚');
{
  T.__reset();
  const fy = new T.Fighter(hero('fangyuan'), 'L', 120, 100);
  const dc = new T.Fighter(hero('drcell'), 'L', 120, 300);
  T.fighters = [fy, dc, dummy('R', 320, 200)];
  const col = dc.colony;
  const log = [];
  for(let i = 0; i < Math.round(6 / DT); i++){      // 模拟 6 秒
    fy.sk.t = 999;                                  // 别让春秋蝉自动发动，保持测试确定性
    T.update(DT);
    if(i % 30 === 0) T.hurt(dc, 10);                // 持续掉血 → 途中会分裂
    T.__flush();
    log.push({ t: T.battleT, dmg: col.dmg, splits: col.splitsUsed,
               cells: cellsOf(col).length, hp: colonyHp(col) });
  }
  const tEnd = T.battleT;
  const before = log[log.length - 1];
  ok(before.splits > 0 && before.cells > 1, '回溯前菌落已分裂（有状态可回滚）');
  const maxHpBefore = fy.maxHp;

  const used = T.cicadaRewind(fy, fy.c.skill);      // 第 1 次：回到 5 秒前
  ok(used === true, '春秋蝉发动成功');
  const exp = log.filter(e => tEnd - e.t >= 5).pop();   // 与引擎同一比较，找出应回到的时刻
  ok(col.dmg === exp.dmg, '菌落累计伤害回到同一时刻（不是只回血不退进度）');
  ok(col.splitsUsed === exp.splits, '已用分裂次数一起退回（血回来了，次数也退了）');
  ok(cellsOf(col).length === exp.cells, '细胞数量回到同一时刻（窗口内新生的细胞被抹除）');
  ok(Math.abs(colonyHp(col) - exp.hp) < 1e-6, '菌落总血与快照时刻一致');
  ok(fy.maxHp === maxHpBefore, '方源自身的成长不被回溯抹掉');

  // 被救回的菌落还能按剩余额度继续分裂
  const survivor = cellsOf(col)[0];
  T.hurt(survivor, 60); T.__flush();
  ok(col.splitsUsed === exp.splits + 1 && cellsOf(col).length === exp.cells + 1,
     '回溯后菌落恢复分裂能力，从回溯点的剩余次数继续');
}

/* =====================================================================
   3) 团灭挽救：能救则救、空放不算、结算只一次且与存活一致
   ===================================================================== */
section('团灭挽救与结算');
{
  T.__reset(); T.headless = false;                  // checkEnd 只在非 headless 下由 update 调用
  const fy = new T.Fighter(hero('fangyuan'), 'L', 120, 100);
  T.fighters = [fy, dummy('R', 320, 200)];
  T.teams = { L: ['fangyuan'], R: ['jishi'] };
  for(let i = 0; i < Math.round(6 / DT); i++){ fy.sk.t = 999; T.update(DT); }  // 攒历史

  const g0 = (T.STATS['fangyuan'] || { games: 0 }).games;
  fy.hp = 0;                                        // 方源阵亡 → 己方团灭
  T.checkEnd();
  ok(fy.alive(), '团灭瞬间春秋蝉把阵亡的方源拉回');
  ok(T.running === true, '挽回成功：比赛继续，未进入结算');
  ok(((T.STATS['fangyuan'] || { games: 0 }).games) === g0, '挽回成功时不记录结算');

  fy.sk.uses = 5; fy.hp = 0;                        // 次数用尽后再团灭
  const jw0 = (T.STATS['jishi'] || { wins: 0 }).wins;
  T.checkEnd();
  ok(T.running === false, '次数用尽：正常判负');
  ok(T.STATS['fangyuan'].games === g0 + 1, '结算只记录一次');
  ok(T.STATS['jishi'].wins === jw0 + 1, '结算结果与场上实际存活一致（jishi 胜）');

  // 没有历史快照时：挽救直接失败，不空耗
  T.__reset();
  const fy2 = new T.Fighter(hero('fangyuan'), 'L', 100, 100);
  fy2.hp = 0;
  T.fighters = [fy2, dummy('R', 320, 200)];
  ok(T.tryWipeSave('L') === false, '无历史快照时团灭挽救失败（不空放）');
}

/* =====================================================================
   4) 召唤物：永久宠物不算存活；分裂细胞算存活
   ===================================================================== */
section('召唤物与存活判定');
{
  T.__reset(); T.headless = false;
  const sy = new T.Fighter(hero('shiyu'), 'L', 120, 100);
  T.fighters = [sy, dummy('R', 320, 200)];
  T.teams = { L: ['shiyu'], R: ['jishi'] };
  T.update(DT);                                     // 第一帧自动召出永久宠物
  const pet = sy.sk.pet;
  ok(pet && pet.alive() && pet.isSummon === true, '永久宠物已召唤且标记为召唤物');
  ok(T.teamAlive('L') === true, '本体活着：队伍存活');

  sy.hp = 0;
  ok(T.teamAlive('L') === false, '本体死后，存活的宠物不算队伍存活');
  const jw = (T.STATS['jishi'] || { wins: 0 }).wins;
  T.checkEnd();
  ok(T.running === false && T.STATS['jishi'].wins === jw + 1, '只剩召唤物的一方被判负');

  // 分裂出的细胞不是召唤物：本体（原细胞）死了，其它细胞仍算存活
  T.__reset();
  const dc = new T.Fighter(hero('drcell'), 'L', 100, 100);
  T.fighters = [dc, dummy('R', 320, 500)];
  const col = dc.colony;
  T.hurt(dc, 60); T.__flush();
  dc.hp = 0;                                        // 弄死最初那个细胞
  ok(T.teamAlive('L') === true, '原细胞死亡后，分裂出的细胞仍算队伍存活');
}

/* =====================================================================
   5) 高压长对局：细胞硬上限、尸体压缩、单帧规模不随时长膨胀
   ===================================================================== */
section('长对局：上限与稳定性');
{
  T.__reset(); T.headless = true;                   // 不提前结算，打满 60 秒高压
  // 分裂 + 回溯 + 两类召唤同场
  T.teams = { L: ['drcell', 'fangyuan'], R: ['qinmu', 'shiyu'] };
  T.fighters = [
    new T.Fighter(hero('drcell'), 'L', 90, 150),
    new T.Fighter(hero('fangyuan'), 'L', 90, 450),
    new T.Fighter(hero('qinmu'), 'R', 310, 150),
    new T.Fighter(hero('shiyu'), 'R', 310, 450),
  ];
  const col = T.fighters[0].colony;
  let maxFighters = 0, maxCells = 0, splitsOk = true;
  const t0 = Date.now();
  for(let i = 0; i < Math.round(60 / DT); i++){
    T.update(DT); T.__flush();
    maxFighters = Math.max(maxFighters, T.fighters.length);
    maxCells = Math.max(maxCells, cellsOf(col).length);
    if(col.splitsUsed > col.maxSplits) splitsOk = false;
  }
  const ms = Date.now() - t0;
  ok(maxCells <= 8, '反复分裂/回溯/再分裂，并存细胞数始终 ≤ 硬上限 8（实测峰值 ' + maxCells + '）');
  ok(splitsOk, '分裂次数全程不超过 maxSplits');
  ok(maxFighters <= 32, '尸体压缩生效：fighters 规模有界（实测峰值 ' + maxFighters + '）');
  ok(T.fighters.length <= 32, '对局结束时场上单位数有界（实测 ' + T.fighters.length + '）');
  console.log('  · 60 秒高压对局模拟耗时 ' + ms + 'ms');
}

/* =====================================================================
   6) 跨局：上一局的菌落/分裂计数/召唤物不残留
   ===================================================================== */
section('跨局无残留');
{
  const w1 = T.runHeadlessMatch('drcell', 'qinmu', 1);
  ok(['drcell', 'qinmu', 'draw'].includes(w1), '第 1 场 headless 对局正常结束（' + w1 + '）');
  const leftover = T.fighters.slice();              // 上一局结束时的场上残留
  const w2 = T.runHeadlessMatch('drcell', 'shiyu', 1);
  ok(['drcell', 'shiyu', 'draw'].includes(w2), '第 2 场 headless 对局正常结束（' + w2 + '）');
  ok(T.fighters.every(u => !leftover.includes(u)), '新一局场上没有任何上一局的单位');

  // 手动再开一局：菌落必须从零开始，且不与上一局共享对象
  T.__reset();
  const dc = new T.Fighter(hero('drcell'), 'L', 100, 100);
  T.fighters = [dc, dummy('R', 320, 200)];
  ok(dc.colony.splitsUsed === 0 && dc.colony.dmg === 0, '新一局菌落进度从零开始');
  ok(!leftover.some(u => u.colony === dc.colony), '新菌落是全新对象，不与上一局共享');
}

/* =====================================================================
   7) 全角色冒烟：每个角色打一场 headless，引擎改动不破坏任何人
   ===================================================================== */
section('全角色冒烟（1v1 vs 基石）');
{
  let bad = 0;
  for(const c of T.ROSTER){
    try{
      const w = T.runHeadlessMatch(c.id, 'jishi', 1);
      if(![c.id, 'jishi', 'draw'].includes(w)){ bad++; console.error('  ✗ ' + c.id + ' 返回了非法结果: ' + w); }
    }catch(e){ bad++; console.error('  ✗ ' + c.id + ' 对局抛异常: ' + (e && e.message)); }
  }
  ok(bad === 0, T.ROSTER.length + ' 个角色全部正常完赛（含春秋蝉团灭挽救链）');
}

/* ---------- 汇总 ---------- */
console.log('\n' + (failures ? '✗ 失败 ' + failures + ' 项' : '✓ 全部通过'));
process.exit(failures ? 1 : 0);
