// ECLIPSE 씬 전환 정리 검증 프로브 (A1~A6 + 회귀).
// 사용: node tools/cleanup-verify.mjs [URL]   (기본 http://localhost:4181/?debug)
// 빌드된 dist를 서버가 서빙 중이어야 한다(PORT=4181 node server/index.mjs).
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const URL = process.argv[2] || process.env.URL || 'http://localhost:4173/?debug';
const CANDIDATES = [
  process.env.CHROME,
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);
const CHROME = CANDIDATES.find((p) => fs.existsSync(p)) || CANDIDATES[0];
const W = `__game.scene.getScene('World')`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ::  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check'],
});
console.log('browser:', CHROME);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
const ev = (fn, arg) => page.evaluate(fn, arg);

try {
  // ---------- 부팅: 게스트 새 게임 → 마을 ----------
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-a="guestNew"]', { timeout: 30000 });
  await ev(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-a="guestNew"]', { timeout: 30000 });
  await page.click('[data-a="guestNew"]');
  await page.waitForSelector('[data-a="ccClass:blade"]', { timeout: 5000 });
  await page.click('[data-a="ccClass:blade"]');
  await wait(150);
  await page.click('[data-a="ccCreate"]');
  await page.waitForFunction(() => {
    const w = window.__game?.scene?.getScene('World');
    return !!(w && w.player && w.mode === 'town' && window.__dbg);
  }, null, { timeout: 30000 });
  // 튜토리얼 대화창이 뜨지 않도록 스토리 확인 처리 + 혹시 열린 UI 닫기
  await ev(() => { const st = window.__dbg.st.S; st.seenStory = ['town1']; st.tutorialDone = true; window.__dbg.UI.close(true); });
  await wait(900);
  await ev(() => window.__dbg.UI.close(true));
  const boot = await ev(() => { const w = __game.scene.getScene('World'); return { mode: w.mode, hp: w.player.hp, max: w.player.maxHp }; });
  check('부팅 후 마을 World 생성', boot.mode === 'town' && boot.hp > 0, boot);

  const counts = () => ev(() => {
    const w = __game.scene.getScene('World');
    const c = w.combat;
    let warnCombat = 0; const warnDetail = [];
    for (const o of w.children.list) if (o.type === 'Text' && (o.text === '!' || o.text === '⚔')) {
      if (o.depth === 150000) { warnCombat++; warnDetail.push({ t: o.text, x: Math.round(o.x), y: Math.round(o.y), active: o.active }); }
    }
    return {
      mode: w.mode, leaving: w.leaving, frozen: c.frozen,
      atks: c.atks.length, teles: c.teles.length, projs: c.projs.length, zones: c.zones.length,
      pend: w.player ? w.player.pending.length : -1,
      stKeys: w.player ? Object.keys(w.player.st).length : -1,
      children: w.children.list.length,
      tweens: w.tweens.getTweens().length,
      timeEvents: (w.time._active?.length || 0) + (w.time._pendingInsertion?.length || 0) + (w.time._pendingRemoval?.length || 0),
      warnCombat, warnDetail, fps: Math.round(__game.loop.actualFps),
    };
  });

  // ---------- T1: 이탈 즉시 원자 정리 + 페이드/신규 씬에서 옛 피해 없음 (A1/A2/A6) ----------
  await ev(() => {
    const w = __game.scene.getScene('World');
    const D = w.dummy; // 마을 훈련 인형(적 팀 Actor)
    window.__t1 = { tele: 0, pend: 0, clock: 0, tween: 0, zoneTick: 0 };
    // 지속 상태(독 2스택 + 화상 1)
    w.player.applyStatus('poison', D); w.player.applyStatus('poison', D); w.player.applyStatus('burn', D);
    // 400ms 예고: 완료 콜백이 카운트 + 플레이어 위치에 후속 판정을 만든다(정리되면 둘 다 미발동)
    const t1tele = w.combat.telegraph({ k: 'circle', x: w.player.x, y: w.player.y, r: 90 }, 400, {}, () => {
      window.__t1.tele++;
      w.combat.strike(D, { k: 'circle', x: w.player.x, y: w.player.y, r: 130 }, { coef: 9, name: 'old-tele' }, 200);
    }, D);
    window.__t1Icon = t1tele.icon || null;
    // 플레이어 다단 지연 후속
    w.player.sched(300, () => { window.__t1.pend++; w.combat.strike(D, { k: 'circle', x: w.player.x, y: w.player.y, r: 120 }, { coef: 9, name: 'old-pend' }, 100); });
    // 씬 Clock 지연 콜백(적 연사/돌진 재귀와 동일 채널)
    w.time.delayedCall(300, () => { window.__t1.clock++; w.combat.projectile(D, w.player.x - 100, w.player.y, 0, 500, 900, 14, 'fx_light', 0xff0000, { coef: 9, name: 'old-clock' }); });
    // 트윈 onComplete(낙창/도약 착지 타격과 동일 채널)
    w.tweens.addCounter({ from: 0, to: 1, duration: 200, onComplete: () => { window.__t1.tween++; w.combat.strike(D, { k: 'circle', x: w.player.x, y: w.player.y, r: 120 }, { coef: 9, name: 'old-tween' }, 100); } });
    // 플레이어 위를 반복 틱하는 고피해 장판(flat 40/tick)
    w.combat.zone(D, { k: 'circle', x: w.player.x, y: w.player.y, r: 100 }, 10000, { coef: 0, flat: 40, dot: true, name: 'old-zone' }, 0xff0000, 250);
    // 화면 밖 형태의 장시간 판정(초기 resolve에서 플레이어 미적중, 이후 잔류)
    w.combat.strike(D, { k: 'circle', x: w.player.x + 700, y: w.player.y, r: 60 }, { coef: 9, name: 'old-atk' }, 5000);
    window.__t1HpSetup = w.player.hp;
  });
  await wait(130);
  // travel() 호출 직후 동기 스냅샷
  const atTravel = await ev(() => {
    const w = __game.scene.getScene('World');
    const hpBefore = w.player.hp;
    w.travel({ mode: 'town', ch: 1 });
    // removeAllEvents는 _active를 _pendingRemoval로 옮기므로, 아직 파기 대기 아닌 live 이벤트만 센다
    const rem = new Set(w.time._pendingRemoval || []);
    const liveEvents = (w.time._active || []).filter((e) => !rem.has(e)).length;
    return { hpBefore, snap: {
      leaving: w.leaving, frozen: w.combat.frozen,
      atks: w.combat.atks.length, teles: w.combat.teles.length, projs: w.combat.projs.length, zones: w.combat.zones.length,
      pend: w.player.pending.length, stKeys: Object.keys(w.player.st).length,
      liveEvents, tweens: w.tweens.getTweens().length,
      iconDestroyed: !window.__t1Icon || window.__t1Icon.scene === undefined,
    } };
  });
  check('T1 travel 직후 전투 큐/상태 즉시 비움', atTravel.snap.atks === 0 && atTravel.snap.teles === 0 && atTravel.snap.projs === 0 && atTravel.snap.zones === 0, atTravel.snap);
  check('T1 이전 세션 Combat frozen 게이트', atTravel.snap.frozen === true, atTravel.snap);
  check('T1 플레이어 예약큐/지속상태 해소', atTravel.snap.pend === 0 && atTravel.snap.stKeys === 0, atTravel.snap);
  check('T1 Clock/Tween 작업 해소 + 예고 아이콘 파괴', atTravel.snap.liveEvents === 0 && atTravel.snap.tweens === 0 && atTravel.snap.iconDestroyed, atTravel.snap);
  await wait(230); // 페이드 중간(주입 후 약 360ms: 300ms 콜백들이 발동했어야 할 시점)
  const midFade = await ev(() => { const w = __game.scene.getScene('World'); return { hp: w.player.hp, hpBefore: window.__t1HpSetup, t1: window.__t1, stillOld: w.combat.frozen }; });
  check('T1 페이드 창에 옛 콜백 0회 발동', midFade.t1.tele === 0 && midFade.t1.pend === 0 && midFade.t1.clock === 0 && midFade.t1.tween === 0, midFade.t1);
  check('T1 페이드 창에 옛 피해 없음(HP 유지)', midFade.hp === atTravel.hpBefore && midFade.hp === midFade.hpBefore, { mid: midFade.hp, atTravel: atTravel.hpBefore, setup: midFade.hpBefore });
  await wait(1900); // restart 완료 + 새 마을 안정화
  const afterT1 = await counts();
  const t1win = await ev(() => window.__t1);
  const t1hp = await ev(() => { const w = __game.scene.getScene('World'); return { hp: w.player.hp, max: w.player.maxHp, st: Object.keys(w.player.st) }; });
  check('T1 새 씬에서 옛 콜백 최종 0회', t1win.tele === 0 && t1win.pend === 0 && t1win.clock === 0 && t1win.tween === 0, t1win);
  check('T1 새 씬 전투 큐 깨끗 + 새 Combat은 active', afterT1.atks === 0 && afterT1.teles === 0 && afterT1.projs === 0 && afterT1.zones === 0 && afterT1.frozen === false && afterT1.mode === 'town', afterT1);
  check('T1 새 플레이어 만피/상태 없음', t1hp.hp >= t1hp.max - 2 && t1hp.st.length === 0, t1hp);
  check('T1 전투 경고 아이콘 잔여 없음(depth150000)', afterT1.warnCombat === 0, { warnCombat: afterT1.warnCombat, detail: afterT1.warnDetail });
  const t1IconAfter = await ev(() => ({ destroyed: !window.__t1Icon || window.__t1Icon.scene === undefined, inList: !!window.__t1Icon?.parentContainer }));
  check('T1 주입 예고 아이콘 객체 파괴 확인', t1IconAfter.destroyed, t1IconAfter);

  // ---------- T2: 같은 씬 내 정상 전투 회귀 (A3) ----------
  await ev(() => __game.scene.getScene('World').travel({ mode: 'field', ch: 1 }));
  await wait(2300);
  await ev(() => { const w = __game.scene.getScene('World'); window.__dbg.UI.close(true); });
  const t2setup = await ev(() => {
    const w = __game.scene.getScene('World');
    const enemies = [...w.enemies];
    for (const e of enemies) if (e.alive && e.die) e.die(); // 자연 전투 소음 제거(사망 연출은 정상 경로)
    const owner = enemies[0] || null;
    window.__t2 = { pendHits: 0, tele: 0, zoneHits: 0 };
    const P = w.player;
    const orig = P.receive.bind(P);
    P.receive = (h) => { if (h && h.dot && h.flat === 7) window.__t2.zoneHits++; return orig(h); };
    // 다단 지연 후속 2회(플레이어 pending 채널) — 적 위치에 즉시 판정
    P.sched(120, () => { window.__t2.pendHits++; if (owner) w.combat.strike(P, { k: 'circle', x: owner.x, y: owner.y, r: 90 }, { coef: 1.4, name: 'reg-multi' }, 120); });
    P.sched(300, () => { window.__t2.pendHits++; if (owner) w.combat.strike(P, { k: 'circle', x: owner.x, y: owner.y, r: 90 }, { coef: 1.4, name: 'reg-multi' }, 120); });
    // 예고 완료 콜백은 정상 발동
    w.combat.telegraph({ k: 'circle', x: P.x + 120, y: P.y, r: 40 }, 200, {}, () => { window.__t2.tele = 1; }, owner);
    // 장판이 260ms 간격으로 반복 틱(flat 7)
    w.combat.zone(owner, { k: 'circle', x: P.x, y: P.y, r: 100 }, 1500, { coef: 0, flat: 7, dot: true, name: 'reg-zone' }, 0x00ff88, 260);
    return { ownerAtk: owner?.atk, hp0: P.hp, max: P.maxHp };
  });
  await wait(1700);
  const t2 = await ev(() => window.__t2);
  check('T2 다단 지연 후속이 같은 씬에서 정상 실행(2회)', t2.pendHits === 2, t2);
  check('T2 예고 완료 콜백 정상 발동', t2.tele === 1, t2);
  check('T2 장판이 리듬대로 반복 틱(>=4회)', t2.zoneHits >= 4, { zoneHits: t2.zoneHits, setup: t2setup });
  // 상태 중첩 규칙(2→2 스택, 3회→캡 3)과 자연 만료
  const stacks = await ev(() => {
    const w = __game.scene.getScene('World'); const P = w.player; const owner = w.enemies.find((e) => e && e.atk) || null;
    P.hp = P.maxHp;
    P.applyStatus('poison', owner); P.applyStatus('poison', owner);
    const s2 = P.st.poison?.stacks;
    P.applyStatus('poison', owner);
    const s3 = P.st.poison?.stacks; const until = P.st.poison.until; const now = w.now;
    return { s2, s3, until, now };
  });
  check('T2 상태 스택 규칙 유지(2회=2, 3회=캡3)', stacks.s2 === 2 && stacks.s3 === 3, stacks);
  await wait(4300);
  const expiry = await ev(() => { const w = __game.scene.getScene('World'); return { until: w.player.st.poison?.until ?? 0, now: w.now, expired: (w.player.st.poison?.until ?? 0) <= w.now }; });
  check('T2 상태가 자연 만료 시각에 도달(틱 로직 무변경)', expiry.expired, expiry);

  // ---------- T3: 보스 큐/지연 후속/소환 예고 무효화 (A1 명시 경로) ----------
  const bossId = await ev(() => __game.scene.getScene('World').ch.dungeons[1].boss);
  await ev((id) => __game.scene.getScene('World').travel({ mode: 'boss', ch: 1, bossId: id }), bossId);
  await wait(2700);
  const t3setup = await ev(() => {
    const w = __game.scene.getScene('World');
    window.__t3 = { q: 0, pend: 0, tele: 0, clock: 0, spawns: 0 };
    const origSpawn = w.spawnEnemy.bind(w);
    w.spawnEnemy = (...a) => { window.__t3.spawns++; return origSpawn(...a); };
    w.boss.q.push({ t: w.now + 500, fn: () => { window.__t3.q++; } });
    w.player.sched(500, () => { window.__t3.pend++; });
    w.boss.tele({ k: 'circle', x: w.player.x, y: w.player.y, r: 90 }, 350, false, () => {
      window.__t3.tele++;
      w.combat.strike(w.boss, { k: 'circle', x: w.player.x, y: w.player.y, r: 130 }, { coef: 6, name: 'boss-old' }, 100);
    });
    w.time.delayedCall(350, () => { window.__t3.clock++; });
    // 실제 보스 'summon' 패턴: 예고 완료 시 소환 콜백이 spawnEnemy를 호출한다
    const summon = w.boss.B.patterns.find((p) => p.type === 'summon');
    if (summon) w.boss.run(summon);
    return { hasBoss: !!w.boss, summon: !!summon, bq: w.boss.q.length, bossMode: w.mode };
  });
  check('T3 보스 씬/소환 패턴 주입', t3setup.hasBoss && t3setup.summon, t3setup);
  await wait(120);
  await ev(() => __game.scene.getScene('World').travel({ mode: 'town', ch: 1 }));
  await wait(2300);
  const t3 = await ev(() => { const w = __game.scene.getScene('World'); delete w.spawnEnemy; return { mode: w.mode, hasBoss: !!w.boss, t3: window.__t3, c: { atks: w.combat.atks.length, teles: w.combat.teles.length, projs: w.combat.projs.length, zones: w.combat.zones.length } }; });
  check('T3 보스 큐/플레이어 예약/예고후속/Clock/소환 모두 미발동',
    t3.t3.q === 0 && t3.t3.pend === 0 && t3.t3.tele === 0 && t3.t3.clock === 0 && t3.t3.spawns === 0, t3.t3);
  check('T3 복귀 마을에 보스/전투 잔여 없음', t3.mode === 'town' && t3.hasBoss === false && t3.c.atks === 0 && t3.c.teles === 0 && t3.c.projs === 0 && t3.c.zones === 0, t3.c);

  // ---------- T4: 12회 왕복 안정성 — 객체/타이머/프레임 추세 (A5) ----------
  const trend = [];
  for (let i = 0; i < 12; i++) {
    await ev(() => __game.scene.getScene('World').travel({ mode: 'field', ch: 1 }));
    await wait(1050);
    trend.push({ phase: 'field', i, ...(await counts()) });
    await ev(() => __game.scene.getScene('World').travel({ mode: 'town', ch: 1 }));
    await wait(1050);
    trend.push({ phase: 'town', i, ...(await counts()) });
  }
  const stat = (phase, key) => trend.filter((t) => t.phase === phase).map((t) => t[key]);
  for (const phase of ['field', 'town']) {
    const ch = stat(phase, 'children'), tw = stat(phase, 'tweens'), te = stat(phase, 'timeEvents'), fps = stat(phase, 'fps');
    const grow = (arr) => arr[arr.length - 1] - arr[0];
    const chBand = Math.max(...ch) - Math.min(...ch);
    console.log(`T4 ${phase}: children=${JSON.stringify(ch)} delta=${grow(ch)} band=${chBand}`);
    console.log(`T4 ${phase}: tweens=${JSON.stringify(tw)} timeEvents=${JSON.stringify(te)} fps=${JSON.stringify(fps)}`);
    check(`T4 ${phase} 객체 수 미누적(마지막-첫 <= 25%)`, grow(ch) <= Math.max(8, Math.round(ch[0] * 0.25)), { first: ch[0], last: ch.at(-1), grow: grow(ch) });
    check(`T4 ${phase} 객체 수 밴드 안정`, chBand <= Math.max(60, Math.round(ch[0] * 0.35)), { min: Math.min(...ch), max: Math.max(...ch), band: chBand });
    check(`T4 ${phase} 타이머 이벤트 미누적`, Math.max(...te) <= 3 && te.at(-1) <= 3, te);
    check(`T4 ${phase} FPS 급격한 하락 없음(>=첫값 60%且>=40)`, fps.at(-1) >= Math.max(40, Math.round(fps[0] * 0.6)), { first: fps[0], last: fps.at(-1), min: Math.min(...fps) });
  }

  // ---------- T5: 90ms 간격 연속 전환 (A6) ----------
  for (let i = 0; i < 6; i++) {
    await ev(() => __game.scene.getScene('World').travel({ mode: 'field', ch: 1 }));
    await wait(90);
  }
  await wait(2600);
  const t5 = await counts();
  check('T5 연속 전환 후 최종 상태 일관(field, leaving 해제, combat active)', t5.mode === 'field' && t5.leaving === false && t5.frozen === false && t5.atks + t5.teles + t5.projs + t5.zones >= 0, t5);
  // 막힘 없이 다시 마을로 전환 가능한지 확인
  await ev(() => __game.scene.getScene('World').travel({ mode: 'town', ch: 1 }));
  await wait(1800);
  const t5b = await counts();
  check('T5 급속 전환 뒤 정상 전환 가능', t5b.mode === 'town' && t5b.leaving === false && t5b.frozen === false, t5b);

  // ---------- T6: 실제 DOM UI 경로(여행의 문)로 전환 ----------
  await ev(() => {
    const w = __game.scene.getScene('World');
    const it = w.interacts.find((i) => (i.label || '').includes('이동'));
    if (it) { w.player.x = it.x; w.player.y = it.y - 20; }
  });
  await wait(200);
  await page.keyboard.press('g');
  await wait(300);
  const travelBtn = await page.$('[data-a="go:field:1"]');
  check('T6 마을 이동 UI 열림', !!travelBtn);
  if (travelBtn) {
    await travelBtn.click();
    await wait(2200);
    const t6 = await counts();
    check('T6 UI 경로 필드 전환 성공 + 정리', t6.mode === 'field' && t6.leaving === false && t6.frozen === false, t6);
  }

  // ---------- 에러 집계 ----------
  const hardErrors = errors.filter((e) => !/favicon|Failed to load resource|net::|WebGL|sw\.js|serviceWorker|The AudioContext|音声|audio/i.test(e));
  check('브라우저 pageerror/치명 console error 없음', hardErrors.length === 0, hardErrors.slice(0, 12));
  if (errors.length) console.log('\n--- all console/page errors (' + errors.length + ') ---\n' + errors.slice(0, 25).join('\n'));
} catch (e) {
  check('프로브 실행 중 예외', false, e.stack || String(e));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
process.exit(failed.length ? 1 : 0);
