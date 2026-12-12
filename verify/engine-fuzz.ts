/**
 * 引擎不变量混沌测试（浏览器内运行，由 verify/cdp-drive.mjs 读取 window.__REPORT__）
 *
 * 对多组配置、多个随机种子，按随机顺序执行 点击 / 撤回 / 移出 / 洗牌 / 破坏 /
 * 圣光 / 强制点击 / 重开，并在每一步后用独立的几何重算 oracle 校验：
 * 块守恒、消除计数、槽位紧凑性与容量、遮挡关系集合与几何/次序严格一致、
 * 双向引用、非棋盘块关系清空、状态机一致性，以及同种子序列可复现。
 */
import { createPinia, setActivePinia } from "pinia";
import useGame from "../src/core/game";
import { useGlobalStore } from "../src/core/globalStore";

/* eslint-disable @typescript-eslint/no-explicit-any */

interface FuzzConfig {
  slotNum: number;
  composeNum: number;
  typeNum: number;
  levelBlockNum: number;
  borderStep: number;
  levelNum: number;
  randomBlocks: number[];
  animals: string[];
}

const ANIMALS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"];

const CONFIGS: FuzzConfig[] = [
  { slotNum: 7, composeNum: 3, typeNum: 3, levelBlockNum: 5, borderStep: 1, levelNum: 3, randomBlocks: [2, 2], animals: ANIMALS },
  { slotNum: 7, composeNum: 3, typeNum: 4, levelBlockNum: 6, borderStep: 1, levelNum: 3, randomBlocks: [3, 3], animals: ANIMALS },
  { slotNum: 5, composeNum: 2, typeNum: 5, levelBlockNum: 4, borderStep: 2, levelNum: 4, randomBlocks: [4], animals: ANIMALS },
  { slotNum: 9, composeNum: 4, typeNum: 6, levelBlockNum: 8, borderStep: 0, levelNum: 5, randomBlocks: [5, 5, 4], animals: ANIMALS },
  // 接近困难难度的规模
  { slotNum: 7, composeNum: 3, typeNum: 12, levelBlockNum: 16, borderStep: 1, levelNum: 8, randomBlocks: [6, 6], animals: ANIMALS.concat(["M", "N", "O", "P"]) },
  // 接近羊了个羊的规模（性能 + 不变量）
  { slotNum: 7, composeNum: 3, typeNum: 18, levelBlockNum: 28, borderStep: 3, levelNum: 15, randomBlocks: [8, 8], animals: ANIMALS.concat(["M", "N", "O", "P", "Q", "R"]) },
];

/** 可复现的伪随机数发生器 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const overlap = (a: BlockType, b: BlockType) =>
  Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;

let totalChecks = 0;
const failures: string[] = [];
const fail = (msg: string) => {
  failures.push(msg);
  if (failures.length <= 80) console.error("INVARIANT FAIL:", msg);
};
const check = (cond: boolean, msg: string) => {
  totalChecks++;
  if (!cond) fail(msg);
};

/**
 * 独立 oracle：不相信引擎维护的关系，按当前坐标与 stackOrder 重算期望关系并逐项比对
 */
function oracle(g: any, cfg: FuzzConfig, label: string) {
  const tag = (m: string) => `${label} :: ${m}`;
  const all: BlockType[] = g.getAllBlocks() as BlockType[];
  const N = g.totalBlockNum.value as number;

  check(all.length === N, tag(`块总数漂移 all=${all.length} total=${N}`));
  const idSet = new Set<number>();
  for (const b of all) {
    check(!idSet.has(b.id), tag(`重复块 id=${b.id}`));
    idSet.add(b.id);
    check(b.x >= 0 && b.x <= 21 && b.y >= 0 && b.y <= 21, tag(`块 ${b.id} 坐标越界 (${b.x},${b.y})`));
  }
  check(idSet.size === N, tag(`id 集合大小 ${idSet.size} != ${N}`));

  const clearedCount = all.filter((b) => b.status === 2).length;
  check(clearedCount === g.clearBlockNum.value, tag(`消除计数 ${g.clearBlockNum.value} != status2 数量 ${clearedCount}`));
  check(g.clearBlockNum.value >= 0 && g.clearBlockNum.value <= N, tag("消除计数越界"));

  // 槽位权威数组
  const slot: BlockType[] = g.getSlotBlocks() as BlockType[];
  check(slot.length === g.currSlotNum.value, tag(`currSlotNum=${g.currSlotNum.value} 与 slotBlocks=${slot.length} 不一致`));
  check(slot.length <= cfg.slotNum, tag(`槽位超容量 ${slot.length}/${cfg.slotNum}`));
  const slotIds = new Set<number>();
  for (const b of slot) {
    check(b.status === 1, tag(`槽内块 ${b.id} status=${b.status}`));
    check(!slotIds.has(b.id), tag(`槽位重复块 id=${b.id}`));
    slotIds.add(b.id);
  }
  const view = g.slotAreaVal.value as (BlockType | null)[];
  check(view.length === cfg.slotNum, tag(`槽位视图长度 ${view.length} != ${cfg.slotNum}`));
  view.forEach((b, i) => {
    if (i < slot.length) {
      check(!!b && b.id === slot[i].id, tag(`槽位视图[${i}] 与权威数组不一致`));
    } else {
      check(b === null, tag(`槽位视图[${i}] 应为 null，实际 ${b ? b.id : "?"}`));
    }
  });

  // 层级棋盘活动块
  const level = g.getLevelBlocks() as BlockType[];
  const active = level.filter((b) => b.status === 0);
  const activeIds = new Set(active.map((b) => b.id));
  for (const b of active) {
    check(idSet.has(b.id), tag(`活动层级块 ${b.id} 不在 allBlocks`));
  }

  // 期望关系
  const expLower = new Map<number, Set<number>>();
  const expHigher = new Map<number, Set<number>>();
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (!overlap(a, b)) continue;
      const aFirst = a.stackOrder < b.stackOrder || (a.stackOrder === b.stackOrder && a.id < b.id);
      const lower = aFirst ? a : b;
      const higher = aFirst ? b : a;
      if (!expLower.has(lower.id)) expLower.set(lower.id, new Set());
      if (!expHigher.has(higher.id)) expHigher.set(higher.id, new Set());
      expLower.get(lower.id)!.add(higher.id);
      expHigher.get(higher.id)!.add(lower.id);
    }
  }

  for (const b of all) {
    const gotLower = new Set(b.lowerThanBlocks.map((x: BlockType) => x.id));
    const gotHigher = new Set(b.higherThanBlocks.map((x: BlockType) => x.id));
    if (b.status === 0 && activeIds.has(b.id)) {
      const el = expLower.get(b.id) ?? new Set<number>();
      const eh = expHigher.get(b.id) ?? new Set<number>();
      check(gotLower.size === el.size && [...el].every((id) => gotLower.has(id)), tag(`块 ${b.id} lowerThan 不符 got=[${[...gotLower]}] exp=[${[...el]}]`));
      check(gotHigher.size === eh.size && [...eh].every((id) => gotHigher.has(id)), tag(`块 ${b.id} higherThan 不符 got=[${[...gotHigher]}] exp=[${[...eh]}]`));
      check(b.level === b.stackOrder, tag(`块 ${b.id} level=${b.level} != stackOrder=${b.stackOrder}`));
    } else {
      check(gotLower.size === 0 && gotHigher.size === 0, tag(`非棋盘块 ${b.id} status=${b.status} 残留关系`));
      check(b.level === 0, tag(`非棋盘块 ${b.id} level=${b.level} 未清零`));
    }
    for (const l of b.lowerThanBlocks) {
      check(l.higherThanBlocks.some((h) => h.id === b.id), tag(`缺少反向引用 ${b.id} -> lower ${l.id}`));
      check(overlap(b, l), tag(`无效（不重叠）遮挡关系 ${b.id}-${l.id}`));
      check(l.stackOrder > b.stackOrder, tag(`遮挡方向次序错误 ${b.id}(${b.stackOrder}) 被 ${l.id}(${l.stackOrder}) 压住`));
    }
    for (const h of b.higherThanBlocks) {
      check(h.lowerThanBlocks.some((l) => l.id === b.id), tag(`缺少反向引用 ${b.id} -> higher ${h.id}`));
    }
  }

  // 随机区：队首可点击，区内块均为正常状态且不参与棋盘关系
  const areas = g.getRandomAreas() as BlockType[][];
  let randomTotal = 0;
  areas.forEach((area, idx) => {
    area.forEach((b) => {
      randomTotal++;
      check(b.status === 0, tag(`随机区 ${idx} 块 ${b.id} status=${b.status}`));
      check(b.origin === "random", tag(`随机区 ${idx} 块 ${b.id} origin=${b.origin}`));
      check(b.lowerThanBlocks.length === 0 && b.higherThanBlocks.length === 0, tag(`随机块 ${b.id} 不应有棋盘关系`));
    });
  });

  // 状态机一致性
  const st = g.gameStatus.value as number;
  if (st === 2) check(slot.length >= cfg.slotNum, tag(`状态为失败但槽位 ${slot.length} < ${cfg.slotNum}`));
  if (st === 3) check(clearedCount >= N, tag(`状态为胜利但消除 ${clearedCount} < ${N}`));
  check(st === 0 || st === 1 || st === 2 || st === 3, tag(`非法 gameStatus=${st}`));

  // DOM 视图与引擎一致性（由挂载了同样渲染逻辑的轻量组件保证时另测；
  // 这里校验响应式视图引用内容）
  const lv = g.levelBlocksVal.value as BlockType[];
  check(lv.length === level.length, tag(`levelBlocksVal 长度 ${lv.length} != 权威 ${level.length}`));
  const rv = g.randomBlocksVal.value as BlockType[][];
  check(rv.length === areas.length, tag(`randomBlocksVal 区数不符`));

  return { N, clearedCount, slotLen: slot.length, activeLevel: active.length, randomTotal };
}

/** 生成每一步的状态签名，用于可复现性比对 */
function signature(g: any): string {
  const all: BlockType[] = g.getAllBlocks();
  const rel = all
    .map((b) => `${b.id}:${b.status}:${b.x},${b.y},o${b.stackOrder}:L[${b.lowerThanBlocks.map((x) => x.id).sort((a, c) => a - c).join(".")}]:H[${b.higherThanBlocks.map((x) => x.id).sort((a, c) => a - c).join(".")}]`)
    .join("|");
  const slot = (g.getSlotBlocks() as BlockType[]).map((b) => b.id).join(",");
  const rand = (g.getRandomAreas() as BlockType[][]).map((a) => a.map((b) => b.id).join("-")).join("/");
  return `${g.totalBlockNum.value}#${g.clearBlockNum.value}#${g.gameStatus.value}#slot[${slot}]#rand[${rand}]#${rel}`;
}

function makeGame(cfg: FuzzConfig) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useGlobalStore();
  store.setGameConfig(cfg as unknown as GameConfigType);
  return useGame();
}

/** 在一个已开局的引擎上跑一串随机操作，每步后 oracle */
function runMix(g: any, cfg: FuzzConfig, rng: () => number, steps: number, label: string) {
  for (let i = 0; i < steps; i++) {
    const roll = rng();
    const active = (g.getLevelBlocks() as BlockType[]).filter((b) => b.status === 0);
    const clickable = active.filter((b) => b.lowerThanBlocks.length === 0);
    const blocked = active.filter((b) => b.lowerThanBlocks.length > 0);
    const slotLen = (g.getSlotBlocks() as BlockType[]).length;

    if (roll < 0.24) {
      // 正常点击一个可点击层级块
      if (clickable.length && slotLen < cfg.slotNum) {
        g.doClickBlock(clickable[Math.floor(rng() * clickable.length)]);
      }
    } else if (roll < 0.34) {
      // 尝试点击被挡住的块：普通点击必须被拒绝；但若圣光尚未消耗或槽满，
      // 则按引擎守卫契约决定是否生效（圣光可穿透遮挡，槽满仍拒绝）
      if (blocked.length) {
        const b = blocked[Math.floor(rng() * blocked.length)];
        const before = b.status;
        const slotBefore = (g.getSlotBlocks() as BlockType[]).length;
        const holyActive = g.isHolyLight.value as boolean;
        const slotAvailable = slotBefore < cfg.slotNum;
        const shouldAccept = holyActive && slotAvailable;
        g.doClickBlock(b);
        if (shouldAccept) {
          check(b.status !== before, `${label}#${i}: 圣光合击被挡块未生效 id=${b.id}`);
          check(g.isHolyLight.value === false, `${label}#${i}: 圣光生效后未消耗`);
        } else {
          check(b.status === before, `${label}#${i}: 被挡块 ${b.id} 竟被点击 (holy=${holyActive},slot=${slotBefore})`);
          check((g.getSlotBlocks() as BlockType[]).length === slotBefore, `${label}#${i}: 被挡点击改变了槽位`);
          check(g.isHolyLight.value === holyActive, `${label}#${i}: 被拒点击不应消耗圣光`);
        }
      }
    } else if (roll < 0.44) {
      // 随机区队首点击
      const areas = g.getRandomAreas() as BlockType[][];
      const nonEmpty = areas.map((a, idx) => ({ a, idx })).filter((x) => x.a.length > 0);
      if (nonEmpty.length && slotLen < cfg.slotNum) {
        const pick = nonEmpty[Math.floor(rng() * nonEmpty.length)];
        g.doClickBlock(pick.a[0], pick.idx);
      }
    } else if (roll < 0.54) {
      g.doRevert();
    } else if (roll < 0.64) {
      g.doRemove();
    } else if (roll < 0.72) {
      g.doShuffle();
      // 洗牌不得改变遮挡结构
      oracle(g, cfg, `${label}#${i} after shuffle`);
    } else if (roll < 0.80) {
      g.doBroke();
    } else if (roll < 0.90) {
      // 圣光 + 点击一个被挡块
      g.doHolyLight();
      if (blocked.length && slotLen < cfg.slotNum) {
        const b = blocked[Math.floor(rng() * blocked.length)];
        g.doClickBlock(b);
        check(g.isHolyLight.value === false, `${label}#${i}: 圣光未被消耗`);
        check(b.status === 1 || b.status === 2, `${label}#${i}: 圣光点击后块状态异常 ${b.status}`);
      } else if (clickable.length && slotLen < cfg.slotNum) {
        g.doClickBlock(clickable[0]);
        check(g.isHolyLight.value === false, `${label}#${i}: 圣光点击可点块后未消耗`);
      }
    } else if (roll < 0.96) {
      // 强制点击（破坏同款通道）
      if (active.length && slotLen < cfg.slotNum) {
        const b = active[Math.floor(rng() * active.length)];
        g.doClickBlock(b, -1, true);
      }
    } else {
      g.doStart();
      oracle(g, cfg, `${label}#${i} restart`);
    }

    oracle(g, cfg, `${label}#${i}`);
  }
}

const t0 = performance.now();

// ---- 1. 多配置 × 多种子混沌 ----
let seedCursor = 1000;
for (let ci = 0; ci < CONFIGS.length; ci++) {
  const cfg = CONFIGS[ci];
  const seedCount = ci >= CONFIGS.length - 2 ? 6 : 24; // 大规模配置少跑几轮
  const steps = ci >= CONFIGS.length - 2 ? 25 : 45;
  for (let s = 0; s < seedCount; s++) {
    const seed = seedCursor++;
    Math.random = mulberry32(seed);
    const g = makeGame(cfg);
    g.doStart();
    oracle(g, cfg, `cfg${ci}/seed${seed}/init`);
    runMix(g, cfg, mulberry32(seed ^ 0x9e3779b9), steps, `cfg${ci}/seed${seed}`);
    // 同实例连续重开 4 局并在每局操作
    for (let k = 0; k < 4; k++) {
      g.doStart();
      oracle(g, cfg, `cfg${ci}/seed${seed}/restart${k}`);
      check(g.currSlotNum.value === 0, `重开后槽未清空 seed${seed} k${k}`);
      check(g.clearBlockNum.value === 0, `重开后消除数未清零 seed${seed} k${k}`);
      check(g.opHistory.length === 0, `重开后 opHistory 未清空 seed${seed} k${k}`);
      check(g.isHolyLight.value === false, `重开后圣光残留 seed${seed} k${k}`);
      check(g.gameStatus.value === 1, `重开后状态非进行中 seed${seed} k${k}`);
      runMix(g, cfg, mulberry32(seed + k * 77 + 1), 12, `cfg${ci}/seed${seed}/r${k}`);
      check(g.getAllBlocks().length === g.totalBlockNum.value, `重开后块数漂移 seed${seed} k${k}`);
    }
  }
}

// ---- 2. 撤回精确还原（避免三消干扰：大合成数 + 少点击）----
{
  const cfg: FuzzConfig = { slotNum: 7, composeNum: 9, typeNum: 4, levelBlockNum: 4, borderStep: 1, levelNum: 2, randomBlocks: [2, 2], animals: ANIMALS };
  Math.random = mulberry32(424242);
  const g = makeGame(cfg);
  g.doStart();
  oracle(g, cfg, "revert-exact init");
  for (let cycle = 0; cycle < 5; cycle++) {
    const before = signature(g);
    const clickable = (g.getLevelBlocks() as BlockType[]).filter((b) => b.status === 0 && b.lowerThanBlocks.length === 0);
    check(clickable.length > 0, `revert-exact cycle${cycle}: 无可见块`);
    const target = clickable[0];
    const targetId = target.id;
    g.doClickBlock(target);
    oracle(g, cfg, `revert-exact cycle${cycle} clicked`);
    check((g.getSlotBlocks() as BlockType[]).some((b) => b.id === targetId), `revert-exact cycle${cycle}: 目标未入槽`);
    g.doRevert();
    oracle(g, cfg, `revert-exact cycle${cycle} reverted`);
    const after = signature(g);
    check(after === before, `revert-exact cycle${cycle}: 撤回后状态未精确还原\nBEFORE ${before.slice(0, 500)}\nAFTER  ${after.slice(0, 500)}`);
  }
}

// ---- 3. 移出后关系重建（强制构造与邻块重叠的情形）----
{
  const cfg: FuzzConfig = { slotNum: 7, composeNum: 3, typeNum: 4, levelBlockNum: 6, borderStep: 1, levelNum: 3, randomBlocks: [2, 2], animals: ANIMALS };
  Math.random = mulberry32(777);
  const g = makeGame(cfg);
  g.doStart();
  // 找一个可点击层级块入槽，再移出
  let clickable = (g.getLevelBlocks() as BlockType[]).filter((b) => b.status === 0 && b.lowerThanBlocks.length === 0);
  const moved = clickable[0];
  g.doClickBlock(moved);
  check(moved.status === 1, "remove-rebuild: 块未入槽");
  g.doRemove();
  check(moved.status === 0 && (g.getSlotBlocks() as BlockType[]).every((b) => b.id !== moved.id), "remove-rebuild: 移出状态错误");
  check(g.getLevelBlocks().some((b: BlockType) => b.id === moved.id), "remove-rebuild: 未回到层级列表");
  // 把移回块放到一个现存活动块旁边（锚点差 1，必重叠），并给它最高次序后重建
  const others = (g.getLevelBlocks() as BlockType[]).filter((b) => b.status === 0 && b.id !== moved.id);
  const neighbor = others[0];
  moved.x = Math.min(21, Math.max(0, neighbor.x + 1));
  moved.y = neighbor.y;
  moved.stackOrder = 999999;
  g.rebuildRelations();
  oracle(g, cfg, "remove-rebuild forced overlap");
  check(moved.lowerThanBlocks.length === 0, "remove-rebuild: 最高次序块不应被挡");
  check(moved.higherThanBlocks.some((b) => b.id === neighbor.id), "remove-rebuild: 移回块未压住重叠邻块");
  check(neighbor.lowerThanBlocks.some((b) => b.id === moved.id), "remove-rebuild: 邻块未被移回块锁住");
  // 再把它放到空旷角落，应不压任何块也不被挡（关系为空但仍可点）
  moved.x = 0;
  moved.y = 0;
  // 找一个不与任何块重叠的位置（尝试若干锚点）
  let spot = false;
  for (let x = 0; x <= 21 && !spot; x++) {
    for (let y = 0; y <= 21 && !spot; y++) {
      const probe = { ...moved, x, y } as BlockType;
      const overlapsAny = (g.getLevelBlocks() as BlockType[]).some((b) => b.status === 0 && b.id !== moved.id && overlap(probe, b));
      if (!overlapsAny) {
        moved.x = x;
        moved.y = y;
        spot = true;
      }
    }
  }
  g.rebuildRelations();
  oracle(g, cfg, "remove-rebuild isolated");
  check(moved.lowerThanBlocks.length === 0 && moved.higherThanBlocks.length === 0, "remove-rebuild: 空旷位置不应有任何关系");
}

// ---- 4. 同种子固定序列两次运行，每步快照一致（A5 可复现）----
// 所有随机源（布局、洗牌、移出坐标、动作选择）都统一走同一个播种 PRNG，
// 因此两次运行是完全相同的确定性重放。
function fixedScript(g: any): string[] {
  const snap: string[] = [];
  snap.push(signature(g));
  for (let i = 0; i < 40; i++) {
    const r = Math.random();
    const active = (g.getLevelBlocks() as BlockType[]).filter((b) => b.status === 0);
    const clickable = active.filter((b) => b.lowerThanBlocks.length === 0);
    if (r < 0.4 && clickable.length) g.doClickBlock(clickable[Math.floor(Math.random() * clickable.length)]);
    else if (r < 0.55) g.doRevert();
    else if (r < 0.7) g.doRemove();
    else if (r < 0.82) g.doShuffle();
    else if (r < 0.92) g.doBroke();
    else g.doHolyLight();
    snap.push(signature(g));
  }
  return snap;
}
{
  const cfg = CONFIGS[1];
  Math.random = mulberry32(987654);
  const g1 = makeGame(cfg);
  g1.doStart();
  const s1 = fixedScript(g1);
  Math.random = mulberry32(987654);
  const g2 = makeGame(cfg);
  g2.doStart();
  const s2 = fixedScript(g2);
  check(s1.length === s2.length, "repro: 快照步数不同");
  for (let i = 0; i < Math.min(s1.length, s2.length); i++) {
    check(s1[i] === s2[i], `repro: 第 ${i} 步签名不一致\nA ${s1[i].slice(0, 800)}\nB ${s2[i].slice(0, 800)}`);
  }
}

const elapsedMs = Math.round(performance.now() - t0);
const report = {
  done: true,
  ok: failures.length === 0,
  failureCount: failures.length,
  failures: failures.slice(0, 60),
  checks: totalChecks,
  elapsedMs,
};
(window as any).__REPORT__ = report;
const el = document.getElementById("report");
if (el) el.textContent = JSON.stringify(report, null, 2);
document.title = report.ok ? "FUZZ_PASS" : "FUZZ_FAIL";
// 恢复一个随机源，避免影响后续同页 E2E（CDP 会另行导航）
Math.random = Math.random;
