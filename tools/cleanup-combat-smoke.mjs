// 실제 입력 기반 전투 회귀 스모크: 마우스/키보드로 콤보·스킬·적 AI를 구동하고
// 수정된 combat/World 코드에서 pageerror가 없고 전투가 실제로 진행되는지 확인한다.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const URL = process.env.URL || 'http://localhost:4173/?debug';
const CHROME = ['C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + ' | ' + (e.stack || '').split('\n')[1]));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 240)); });
const ev = (fn, a) => page.evaluate(fn, a);

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-a="guestNew"]', { timeout: 30000 });
await ev(() => localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-a="guestNew"]', { timeout: 30000 });
await page.click('[data-a="guestNew"]');
await page.waitForSelector('[data-a="ccClass:blade"]');
await page.click('[data-a="ccClass:blade"]');
await wait(150);
await page.click('[data-a="ccCreate"]');
await page.waitForFunction(() => !!window.__game?.scene?.getScene('World')?.player && window.__dbg, null, { timeout: 30000 });
await ev(() => { const st = window.__dbg.st.S; st.seenStory = ['town1']; st.tutorialDone = true; for (let i = 0; i < 10; i++) window.__dbg.st.debugLevelUp(); window.__dbg.UI.close(true); });
await wait(800);
await ev(() => window.__dbg.UI.close(true));

await ev(() => __game.scene.getScene('World').travel({ mode: 'field', ch: 1 }));
await wait(2300);

// 적 근처로 이동 후 실제 마우스/키보드 전투
const aim = async () => ev(() => {
  const w = __game.scene.getScene('World'); const P = w.player;
  const e = w.nearestEnemy(P.x, P.y, 2000);
  if (!e) return null;
  // 도구 스크립트와 동일하게 판정 거리 내로 배치(이동/충돌은 게임 로직이 별도 검증됨)
  P.x = e.x - 46; P.y = e.y;
  const c = w.cameras.main;
  return { x: e.x - c.worldView.x, y: e.y - c.worldView.y - 16, d: Math.hypot(e.x - P.x, e.y - P.y), id: e.name };
});
let engaged = 0;
for (let i = 0; i < 26; i++) {
  const p = await aim();
  if (!p) { await wait(300); continue; }
  engaged++;
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y, { button: i % 5 === 4 ? 'right' : 'left' });
  if (i % 6 === 2) await page.keyboard.press('q');
  if (i % 9 === 4) await page.keyboard.press('e');
  if (i % 11 === 7) await page.keyboard.press('Space');
  if (i % 13 === 9) await page.keyboard.press('f');
  await wait(230);
}
// 활성(정상 세션) 투사체 경로 검증: 플레이어 팀 투사체를 적 방향으로 직접 발사
const projCheck = await ev(() => {
  const w = __game.scene.getScene('World'); const P = w.player;
  const e = w.nearestEnemy(P.x, P.y, 500);
  const before = w.combat.projs.length;
  if (e) { const p = w.combat.projectile(P, P.x, P.y - 16, Math.atan2(e.y - P.y, e.x - P.x), 520, 700, 12, 'fx_trace', 0x88aaff, { coef: 1.2, name: 'smoke-proj', moveId: 'smoke' + Date.now() }); window.__smokeProj = p; }
  return { before, after: w.combat.projs.length, hasTarget: !!e };
});
await wait(1700);
const projAfter = await ev(() => ({ len: __game.scene.getScene('World').combat.projs.length, myDead: window.__smokeProj ? !!window.__smokeProj.dead : null, myImgGone: window.__smokeProj?.img ? window.__smokeProj.img.scene === undefined : true }));
console.log('PROJ', JSON.stringify(projCheck), 'after 1700ms:', JSON.stringify(projAfter));
await wait(1500); // 적 AI 반격/상태 전개 관찰
const mid = await ev(() => { const w = __game.scene.getScene('World'); return {
  mode: w.mode, hp: Math.round(w.player.hp), max: w.player.maxHp, alive: w.player.alive,
  kills: w.run.kills, combo: w.player.combo.best, score: Math.round(w.player.combo.score),
  enemies: w.enemies.filter((e) => e.alive).length,
  c: { atks: w.combat.atks.length, teles: w.combat.teles.length, projs: w.combat.projs.length, zones: w.combat.zones.length },
  statuses: Object.keys(w.player.st),
}; });
console.log('COMBAT MID', JSON.stringify(mid));

// 전투 한가운데서 즉시 이탈 → 정리/무피해 재확인
await ev(() => { const w = __game.scene.getScene('World'); window.__smokeHp = w.player.hp; w.travel({ mode: 'town', ch: 1 }); });
await wait(120);
const fade = await ev(() => { const w = __game.scene.getScene('World'); return { hp: w.player.hp, hp0: window.__smokeHp, frozen: w.combat.frozen, n: [w.combat.atks.length, w.combat.teles.length, w.combat.projs.length, w.combat.zones.length] }; });
console.log('FADE', JSON.stringify(fade));
await wait(2000);
const end = await ev(() => { const w = __game.scene.getScene('World'); return { mode: w.mode, hp: w.player.hp, max: w.player.maxHp, alive: w.player.alive, errors2: 0, c: [w.combat.atks.length, w.combat.teles.length, w.combat.projs.length, w.combat.zones.length], frozen: w.combat.frozen }; });
console.log('END', JSON.stringify(end));
const hard = errors.filter((e) => !/favicon|Failed to load resource|net::|WebGL|sw\.js|serviceWorker|AudioContext/i.test(e));
console.log('ENGAGED', engaged);
console.log('ERRORS', errors.length); errors.slice(0, 15).forEach((e) => console.log(' ', e));
const ok = engaged >= 5 && mid.kills >= 1 && mid.alive && projCheck.hasTarget && projCheck.after === 1 && projAfter.myDead === true && fade.hp === fade.hp0 && fade.frozen && fade.n.every((n) => n === 0) && end.mode === 'town' && end.frozen === false && hard.length === 0;
console.log(ok ? 'COMBAT SMOKE PASS' : 'COMBAT SMOKE FAIL');
await browser.close();
process.exit(ok ? 0 : 1);
