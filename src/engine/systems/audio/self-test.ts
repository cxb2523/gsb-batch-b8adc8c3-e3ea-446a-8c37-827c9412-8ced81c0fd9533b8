import { readDefined } from '../../core/prelude';
import { GameEvents } from '../../core/events';
import type { GameContext } from '../../context';
import type { AudioPos, AudioShared, RuntimeAudio, SelfTestOpts } from './types';

interface SelfTestRuntime {
  setIntensity: (v: number) => void;
  update: (dt: number) => void;
  debug: () => unknown;
}

export async function renderAudioSelfTest(
  audioCtx: RuntimeAudio,
  readyPromise: Promise<void>,
  buffers: Map<string, AudioBuffer>,
  createAudioRuntime: (
    ctx: GameContext,
    audioCtx: RuntimeAudio,
    shared: AudioShared | null,
  ) => SelfTestRuntime,
  raw?: SelfTestOpts,
) {
  const te = raw ?? {};
  await readyPromise;
  const he = audioCtx.sampleRate,
    pe = te.seconds || 10,
    ge = new OfflineAudioContext(2, he * pe, he),
    ye = new Map<string, ((payload?: unknown) => void)[]>(),
    Le = {
      on(Tt: string, Ai: (payload?: unknown) => void): void {
        const list = ye.get(Tt) ?? [];
        list.push(Ai);
        ye.set(Tt, list);
      },
      emit(Tt: string, Ai?: unknown): void {
        for (const sn of ye.get(Tt) ?? []) {
          sn(Ai);
        }
      },
    },
    ke = new Float32Array(16);
  ke[0] = ke[5] = ke[10] = ke[15] = 1;
  ke[13] = 1.7;
  const Ue = [
      {
        type: 'spotter',
        alive: true,
        pos: { x: 6, y: 4, z: -9 },
      },
      {
        type: 'lurcher',
        alive: true,
        pos: { x: -8, y: 0, z: -14 },
      },
      {
        type: 'spotter',
        alive: true,
        pos: { x: 0, y: 5, z: -30 },
      },
    ],
    ct = {
      min: { x: -99, y: -9, z: -99 },
      max: { x: 99, y: 99, z: 99 },
    },
    De = {
      events: Le,
      params: {},
      camera: { matrixWorld: { elements: ke } },
      enemies: { list: [] as { type: string; alive: boolean; pos: AudioPos }[] },
      level: {
        interiorBoxes: (() => {
          if (te.interior) {
            return [ct];
          }
          return [
            {
              min: { x: 500, y: 0, z: 500 },
              max: { x: 501, y: 1, z: 501 },
            },
          ];
        })(),
        objectives: [{ id: 'A', pos: { x: 4, y: 0, z: 3 } }],
      },
    },
    it = createAudioRuntime(De as unknown as GameContext, ge as RuntimeAudio, {
      bufs: buffers,
    }),
    gt = 0.02;
  let Ot = 0;
  const xn = (Tt: number): void => {
    const Ai = Tt * gt;
    if (Tt === 0) {
      Le.emit(GameEvents.GameState, { state: 'playing' });
    }
    if (Ai < 3 && Tt % 23 === 0) {
      Le.emit(GameEvents.PlayerStep, { surface: 'concrete', sprint: false });
    }
    if (Tt === 150) {
      for (const sn of Ue) {
        De.enemies.list.push(sn);
        Le.emit(GameEvents.EnemySpawn, { enemy: sn });
      }
      Le.emit(GameEvents.EnemyAlert, { enemy: Ue[0] });
      it.setIntensity(1);
    }
    if (Ai >= 3 && Ai < 6) {
      if (Tt % 4 === 0 && (Ai < 4.2 || Ai > 4.8)) {
        Le.emit(GameEvents.WeaponFire, {});
        Le.emit(GameEvents.Impact, {
          point: { x: 4, y: 1, z: -12 },
          surface: Tt % 8 ? 'metal' : 'concrete',
          from: 'player',
        });
        Le.emit(GameEvents.ShellBounce, {
          pos: { x: 0.6, y: 0, z: 0.2 },
          surface: 'concrete',
        });
      }
      if (Tt % 13 === 0) {
        Le.emit(GameEvents.EnemyFire, {
          enemy: Ue[0],
          pos: readDefined(Ue[0]).pos,
          type: 'spotter',
        });
      }
      if (Tt % 17 === 0) {
        Le.emit(GameEvents.EnemyFire, {
          enemy: Ue[1],
          pos: readDefined(Ue[1]).pos,
          type: 'lurcher',
        });
      }
      if (Tt % 25 === 0) {
        Le.emit(GameEvents.EnemyStep, { pos: readDefined(Ue[1]).pos, type: 'lurcher' });
      }
    }
    if (Tt === 300) {
      Le.emit(GameEvents.Explosion, {
        pos: { x: 3, y: 0, z: -5 },
        size: 1.5,
      });
    }
    if (Tt === 350) {
      Le.emit(GameEvents.PlayerHit, { amount: 20 });
    }
    if (Tt === 360) {
      readDefined(Ue[0]).alive = false;
      Le.emit(GameEvents.EnemyKilled, {
        enemy: Ue[0],
        pos: readDefined(Ue[0]).pos,
        type: 'spotter',
      });
    }
    if (Tt === 400) {
      Le.emit(GameEvents.ObjectiveDone, { id: 'A', index: 0, total: 3 });
      it.setIntensity(0.15);
    }
  };
  for (let Tt = 1; Tt * gt < pe - 0.01; Tt += 1) {
    void ge.suspend(Tt * gt).then((): undefined => {
      xn(Tt);
      it.update(gt);
      Ot += 1;
      void ge.resume();
      return undefined;
    });
  }
  xn(0);
  it.update(gt);
  const $shared = performance.now(),
    Ht = await ge.startRendering(),
    Je = performance.now() - $shared,
    Pt = {
      interior: Boolean(te.interior),
      renderMs: Math.round(Je),
      steps: Ot,
      peak: 0,
      over: 0,
      nan: 0,
      rmsDb: [] as number[],
      inst: it.debug(),
    },
    Vt = Ht.getChannelData(0),
    ss = Ht.getChannelData(1),
    Hs = Math.round(he / 2);
  for (let Tt = 0; Tt * Hs < Vt.length; Tt += 1) {
    let Ai = 0;
    for (let sn = Tt * Hs; sn < (Tt + 1) * Hs && sn < Vt.length; sn += 1) {
      const os = Vt[sn],
        rs = ss[sn];
      if (!(Math.abs(readDefined(os)) < 1e9) || !(Math.abs(readDefined(rs)) < 1e9)) {
        Pt.nan += 1;
      }
      const Ni = Math.max(Math.abs(readDefined(os)), Math.abs(readDefined(rs)));
      if (Ni > Pt.peak) {
        Pt.peak = Ni;
      }
      if (Ni >= 0.999) {
        Pt.over += 1;
      }
      Ai += readDefined(os) * readDefined(os) + readDefined(rs) * readDefined(rs);
    }
    Pt.rmsDb.push(+(10 * Math.log10(Ai / (2 * Hs) + 1e-12)).toFixed(1));
  }
  return ((Pt.peak = +Pt.peak.toFixed(3)), Pt);
}
