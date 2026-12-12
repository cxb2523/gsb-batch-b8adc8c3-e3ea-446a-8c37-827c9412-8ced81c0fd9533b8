// Node 下运行引擎复现追踪（经 esbuild 打包），用于定位播种重放差异
import "./node-shim";
import { createPinia, setActivePinia } from "pinia";
import useGame from "../src/core/game";
import { useGlobalStore } from "../src/core/globalStore";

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

const cfg: any = {
  slotNum: 7, composeNum: 3, typeNum: 4, levelBlockNum: 6, borderStep: 1, levelNum: 3,
  randomBlocks: [3, 3],
  animals: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"],
};

function makeGame() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useGlobalStore();
  store.setGameConfig(cfg);
  return useGame();
}

function sig(g: any) {
  return (g.getAllBlocks() as BlockType[])
    .map((b) => `${b.id}:${b.type}:${b.status}:${b.x},${b.y},o${b.stackOrder}:L[${b.lowerThanBlocks.map((x) => x.id).sort((a, c) => a - c).join(".")}]`)
    .join("|") + `#slot[${g.getSlotBlocks().map((b: BlockType) => b.id + ":" + b.type).join(",")}]#clear=${g.clearBlockNum.value}`;
}

function traceRun(label: string) {
  Math.random = mulberry32(987654) as any;
  const g = makeGame();
  g.doStart();
  const steps: string[] = ["INIT " + sig(g)];
  const rolls: string[] = [];
  for (let i = 0; i < 12; i++) {
    const r = Math.random();
    const active = (g.getLevelBlocks() as BlockType[]).filter((b) => b.status === 0);
    const clickable = active.filter((b) => b.lowerThanBlocks.length === 0);
    let action = "?";
    let target = -1;
    if (r < 0.4 && clickable.length) {
      const idx = Math.floor(Math.random() * clickable.length);
      target = clickable[idx].id;
      action = `click(${target})`;
      g.doClickBlock(clickable[idx]);
    } else if (r < 0.55) { action = "revert"; g.doRevert(); }
    else if (r < 0.7) { action = "remove"; g.doRemove(); }
    else if (r < 0.82) { action = "shuffle"; g.doShuffle(); }
    else if (r < 0.92) { action = "broke"; g.doBroke(); }
    else { action = "holy"; g.doHolyLight(); }
    rolls.push(`i${i} r=${r.toFixed(6)} ${action}`);
    steps.push(`AFTER ${action} :: ${sig(g)}`);
  }
  return { steps, rolls };
}

const a = traceRun("A");
const b = traceRun("B");
console.log("=== ROLLS A ===");
a.rolls.forEach((r, i) => console.log(r, "| B:", b.rolls[i]));
for (let i = 0; i < a.steps.length; i++) {
  if (a.steps[i] !== b.steps[i]) {
    console.log(`\n=== FIRST DIVERGENCE at snapshot ${i} ===`);
    console.log("A:", a.steps[i].slice(0, 2000));
    console.log("B:", b.steps[i].slice(0, 2000));
    break;
  }
}
if (a.steps.every((s, i) => s === b.steps[i])) console.log("REPLAY IDENTICAL");
