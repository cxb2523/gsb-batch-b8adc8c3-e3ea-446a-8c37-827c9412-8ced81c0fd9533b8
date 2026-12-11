import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '../../three/binds';
import { buildReloadPlans, type HandPose } from './reload-anim';
import {
  checkpointForTime,
  createTubeReload,
  resolveStagedResume,
  stepTubeReload,
  TUBE_TIMING,
} from './reload-stage';

const pose = (x: number, y: number, z: number): HandPose => ({
  p: new Vector3(x, y, z),
  q: new Quaternion(),
});

const plans = buildReloadPlans({
  rest: pose(-0.04, -0.08, -0.2),
  grip: pose(-0.03, -0.12, -0.07),
  handle: pose(-0.05, -0.01, -0.07),
  well: new Vector3(0, -0.02, -0.066),
  magAxis: new Vector3(0, -1, 0),
  magPull: 0.07,
  magRake: 0.2,
  left: new Vector3(-1, 0, 0),
  pouch: new Vector3(-0.15, -0.4, 0.1),
  rackTravel: 0.055,
  showWell: [-0.05, 0.08, 0, 0.2, 0.1, -0.6],
  showLeft: [0.01, 0.02, 0, 0.1, 0.2, 0.3],
  down: new Vector3(0.5, -0.85, 0).normalize(),
});

describe('staged box/pistol reload checkpoints', () => {
  it('saves mag_out and mag_in checkpoints on empty reload and skips completed phases on resume', () => {
    const plan = plans.empty;
    expect(checkpointForTime(plan, plan.cues.magout - 0.05, true)).toBe('none');
    expect(checkpointForTime(plan, plan.cues.magout + 0.05, true)).toBe('mag_out');
    expect(checkpointForTime(plan, plan.cues.magin + 0.02, true)).toBe('mag_in');
    expect(checkpointForTime(plan, (plan.cues.bolt ?? plan.T) + 0.02, true)).toBe('none');

    const resumeMagOut = resolveStagedResume(plan, 'mag_out', true);
    expect(resumeMagOut.startTime).toBeGreaterThan(plan.cues.magout);
    expect(resumeMagOut.startTime).toBeLessThan(plan.cues.magin);
    expect(resumeMagOut.prefired['magout']).toBe(1);
    expect(resumeMagOut.prefired['magin']).toBeUndefined();

    const resumeMagIn = resolveStagedResume(plan, 'mag_in', true);
    expect(resumeMagIn.startTime).toBeGreaterThan(plan.cues.tap);
    expect(resumeMagIn.startTime).toBeLessThan(plan.cues.bolt!);
    expect(resumeMagIn.prefired['magout']).toBe(1);
    expect(resumeMagIn.prefired['magin']).toBe(1);
    expect(resumeMagIn.prefired['tap']).toBe(1);
  });

  it('completes tactical reload checkpoint immediately after magin', () => {
    const plan = plans.tactical;
    expect(checkpointForTime(plan, plan.cues.magout + 0.05, false)).toBe('mag_out');
    expect(checkpointForTime(plan, plan.cues.magin + 0.02, false)).toBe('none');
  });
});

describe('tube-fed shotgun shell-by-shell reload', () => {
  it('loads one shell per cycle and pumps once when started empty', () => {
    const st = createTubeReload(true);
    let ammo = 0;
    let reserve = 10;
    let pumps = 0;
    let done = false;

    for (let step = 0; step < 600 && !done; step += 1) {
      const res = stepTubeReload(st, 0.02, ammo, 3, reserve);
      if (res.seatedShell) {
        ammo += 1;
        reserve -= 1;
      }
      if (res.pumpedChamber) {
        pumps += 1;
      }
      done = res.done;
    }

    expect(done).toBe(true);
    expect(ammo).toBe(3);
    expect(reserve).toBe(7);
    expect(pumps).toBe(1);
  });

  it('interrupts cleanly right after the current shell seats when fire/ADS is pressed', () => {
    const st = createTubeReload(false);
    let ammo = 1;
    let reserve = 10;
    let done = false;

    // Enter + partway into first shell, then interrupt
    stepTubeReload(st, TUBE_TIMING.enterSec + 0.01, ammo, 6, reserve);
    st.interrupt = true;

    for (let step = 0; step < 200 && !done; step += 1) {
      const res = stepTubeReload(st, 0.02, ammo, 6, reserve);
      if (res.seatedShell) {
        ammo += 1;
        reserve -= 1;
      }
      done = res.done;
    }

    expect(done).toBe(true);
    expect(ammo).toBe(2);
    expect(reserve).toBe(9);
  });
});
