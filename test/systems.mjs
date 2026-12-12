// Checks the aircraft systems against what a pilot is taught to expect.
//   node test/systems.mjs
import { FlightModel, Autopilot, KT, FT, D2R, stillAir } from '../js/fdm.js';
import { Systems } from '../js/systems.js';

const DT = 1 / 240, rows = [];
const row = (name, got, want, unit, tol) => rows.push({ name, got, want, unit, ok: Math.abs(got - want) <= tol });
const check = (name, pass, note = '') => rows.push({ name, got: pass ? 1 : 0, want: 1, unit: note, ok: !!pass });
const clear = { oat: 15, lwc: 0, precip: 0, humidity: 0.5, lat: 46, variation: 0 };
const deg = (a) => ((a / D2R) % 360 + 360) % 360;
const dAng = (a, b) => { let d = (a - b) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };

function flying({ ias = 95, alt = 1500, heading = 0, throttle = 0.65 } = {}) {
  const fm = new FlightModel(stillAir);
  fm.reset({ alt, heading: heading * D2R, speed: ias * KT, pitch: 0.03, throttle });
  const sys = new Systems(fm), ap = new Autopilot(fm);
  ap.engage('alt');
  const run = (sec, wx = clear, each) => { for (let i = 0; i < sec / DT; i++) { ap.update(DT); fm.step(DT); sys.update(DT, wx); if (each && each(i * DT) === false) break; } };
  return { fm, sys, ap, run };
}

// ---- icing: fly level through freezing cloud and watch the aircraft degrade
{
  const { fm, sys, ap, run } = flying({ ias: 100 });
  run(40);
  fm.ctl.throttle = 0.8; run(60);
  const v0 = fm.out.ias / KT;
  run(480, { ...clear, oat: -7, lwc: 1 });
  check('Ice builds in freezing cloud', sys.ice > 0.8, `ice ${sys.ice.toFixed(2)} after 8 min`);
  row('Speed lost to severe ice at the same power', v0 - fm.out.ias / KT, 24, 'kt', 14);
  check('Still holding altitude at 80 % power with a full load of ice', fm.out.alt > 1450);
  check('Unheated pitot freezes over', sys.trapPitot !== null);
  // blocked pitot: indicated airspeed now rises in a climb, like an altimeter
  const i0 = sys.ind.ias / KT; ap.alt += 300; fm.ctl.throttle = 1;
  run(60, { ...clear, oat: -7, lwc: 0 });
  check('Blocked airspeed indicator reads higher as you climb', sys.ind.ias / KT > i0 + 5 || fm.out.alt < ap.alt - 250, `${i0.toFixed(0)} -> ${(sys.ind.ias / KT).toFixed(0)} kt indicated, true ${(fm.out.ias / KT).toFixed(0)}`);
}
{
  // stall speed with a full load of ice, measured the same way as the handbook check
  const stall = (ice) => { const { fm, sys, run } = flying({ ias: 70, alt: 1000, throttle: 0.12 }); let v = 0; fm.fx.ice = ice;
    run(200, clear, (t) => { fm.fx.ice = ice; if (t > 6 && fm.out.stalled > 0.3) { v = fm.out.tas / KT; return false; } }); return v; };
  const clean = stall(0), iced = stall(1);
  row('Stall speed rise with severe ice', iced - clean, 9, 'kt', 5);
}
{
  const { fm, sys, run } = flying();
  sys.sw.pitotHeat = true;
  run(240, { ...clear, oat: -7, lwc: 1 });
  check('Pitot heat keeps the airspeed alive', sys.trapPitot === null);
  run(900, { ...clear, oat: 12, lwc: 0 });
  check('Ice melts in warm air', sys.ice < 0.05, `ice ${sys.ice.toFixed(2)} after 15 min at +12 C`);
}

// ---- vacuum failure: the attitude indicator leans over slowly, and no flag drops
{
  const { fm, sys, run } = flying();
  run(20);
  check('Gyros agree with the horizon when healthy', Math.abs(sys.ind.roll - fm.out.roll) < 0.01);
  sys.fail('vacuum');
  run(60);
  const e1 = Math.abs(sys.ind.roll - fm.out.roll) / D2R;
  run(240);
  const e2 = Math.abs(sys.ind.roll - fm.out.roll) / D2R;
  check('After a vacuum failure the attitude indicator is still nearly right a minute later', e1 < 4, `${e1.toFixed(1)} deg`);
  check('...and badly wrong five minutes later', e2 > 15, `${e2.toFixed(0)} deg`);
  check('Low-vacuum warning shows', sys.ind.lowVac);
}
// ---- heading gyro drift: about a degree every few minutes, needs resetting
{
  const { fm, sys, run } = flying({ heading: 90 });
  sys.syncHeading(); run(900);
  const drift = Math.abs(dAng(deg(sys.ind.heading), deg(fm.out.heading)));
  row('Heading gyro drift in 15 minutes', drift, 3.5, 'deg', 2.5);
}

// ---- compass errors (northern hemisphere)
{
  // accelerate on an east heading: the compass swings toward north ("accelerate north, decelerate south")
  const { fm, sys, run } = flying({ heading: 90, ias: 80, throttle: 0.5 });
  run(40);
  const c0 = deg(sys.ind.compass);
  fm.ctl.throttle = 1; let minC = c0;
  run(8, clear, () => { minC = Math.min(minC, deg(sys.ind.compass)); });
  check('Accelerating eastbound, the compass swings toward north', c0 - minC > 3, `${c0.toFixed(0)} -> ${minC.toFixed(0)}`);
}
{
  // roll into a turn from north: the compass first shows a turn the other way ("undershoot north")
  const { fm, sys, ap, run } = flying({ heading: 0 });
  run(40);
  ap.heading = 60 * D2R; let worst = 0;
  run(6, clear, () => { worst = Math.min(worst, dAng(deg(sys.ind.compass), deg(fm.out.heading))); });
  check('Turning east from north, the compass lags behind the turn', worst < -8, `${worst.toFixed(0)} deg behind`);
}
{
  const { fm, sys, ap, run } = flying({ heading: 180 });
  run(40);
  ap.heading = 240 * D2R; let lead = 0;
  run(6, clear, () => { lead = Math.max(lead, dAng(deg(sys.ind.compass), deg(fm.out.heading))); });
  check('Turning west from south, the compass leads the turn', lead > 8, `${lead.toFixed(0)} deg ahead`);
}
{
  const { fm, sys, run } = flying({ heading: 270 });
  run(60);
  row('In steady level flight the compass reads the heading', dAng(deg(sys.ind.compass), 270), 0, 'deg', 2);
}

// ---- electrics
{
  const { fm, sys, run } = flying();
  run(10); const v0 = sys.volts;
  sys.fail('alternator'); run(60);
  check('Alternator failure: bus drops to battery voltage and the warning lights', v0 > 27.5 && sys.volts < 25.5 && sys.ind.lowVolts, `${v0.toFixed(1)} -> ${sys.volts.toFixed(1)} V`);
  let t = 60; while (sys.powered && t < 4 * 3600) { sys.update(1, clear); t += 1; }   // the aircraft need not move for the battery to run down
  row('Battery life with everything left on', t / 60, 95, 'min', 40);
  check('With the battery flat the turn coordinator flags and the flaps are dead', sys.ind.tcFlag && !fm.fx.flapPower);
  sys.repair();
}
// ---- magneto check on the ground at 1800 rpm
{
  const fm = new FlightModel(stillAir); fm.reset({});
  const sys = new Systems(fm);
  const run = (sec) => { for (let i = 0; i < sec / DT; i++) { fm.step(DT); sys.update(DT, clear); } };
  for (let k = 0; k < 40; k++) { run(1); fm.ctl.throttle += 0.004 * (1800 - fm.out.rpm) / 100; }
  const both = fm.out.rpm; sys.sw.magnetos = 1; run(6);
  row('Magneto check: RPM drop on one magneto', both - fm.out.rpm, 90, 'rpm', 60);
  sys.sw.magnetos = 0; run(4);
  check('Magnetos off stops the engine', !fm.out.firing);
}
// ---- fuel selector
{
  const { fm, sys, run } = flying();
  sys.sw.tank = 'left'; fm.fuel = 6; sys.tanks = [0.15, 5.85]; sys.lastFuel = 6;
  run(120);
  check('Running a tank dry stops the engine with fuel still aboard', !fm.out.firing && fm.fuel > 5, `${fm.fuel.toFixed(1)} kg left in the other tank`);
  sys.sw.tank = 'both'; run(8);
  check('Switching tanks brings it back (the propeller is still windmilling)', fm.out.firing);
}
// ---- oil loss ends in a seized engine
{
  const { fm, sys, run } = flying();
  sys.fail('oil'); run(60);
  check('Oil pressure falls first', sys.ind.oilP < 5 && fm.out.firing);
  run(400);
  check('...then the engine seizes', sys.seized && !fm.out.firing);
}

// ---- recovery: leaving the icing conditions or heating the pitot must return every
//      pitot-static instrument to the truth, together, never leave one frozen behind
{
  const { fm, sys, run } = flying({ ias: 100 });
  run(60);
  run(420, { ...clear, oat: -7, lwc: 1 });                 // freeze both the wing and the pitot
  check('Icing leaves the pitot trapped', sys.trapPitot !== null && sys.ice > 0.5, `ice ${sys.ice.toFixed(2)}`);
  run(900, { ...clear, oat: 10, lwc: 0 });                // fly out into warm, dry air
  check('Leaving the cloud melts the airframe ice', sys.ice < 0.05, `ice ${sys.ice.toFixed(3)}`);
  check('...and clears the pitot', sys.trapPitot === null, `pitotIce ${sys.pitotIce.toFixed(3)}`);
  check('Recovered airspeed matches the true airspeed', Math.abs(sys.ind.ias - fm.out.ias) / KT < 5,
    `${(sys.ind.ias / KT).toFixed(1)} vs ${(fm.out.ias / KT).toFixed(1)} kt`);
  check('Recovered VSI matches the true VSI', Math.abs(sys.ind.vsInd - fm.out.vsInd) < 0.5,
    `${(sys.ind.vsInd / FT * 60).toFixed(0)} vs ${(fm.out.vsInd / FT * 60).toFixed(0)} fpm`);
  check('Recovered altimeter matches the true altitude', Math.abs(sys.ind.altInd - fm.out.altInd) / FT < 25,
    `${(sys.ind.altInd / FT).toFixed(0)} vs ${(fm.out.altInd / FT).toFixed(0)} ft`);
}
{
  // pitot heat switched on after the blockage: the trap releases and the ASI comes home
  const { fm, sys, run } = flying({ ias: 100 });
  run(300, { ...clear, oat: -7, lwc: 1 });
  check('Unheated pitot is blocked', sys.trapPitot !== null);
  sys.sw.pitotHeat = true;
  run(120);
  check('Pitot heat releases the blockage', sys.trapPitot === null && sys.pitotIce === 0);
  check('ASI is correct again after heating', Math.abs(sys.ind.ias - fm.out.ias) / KT < 5);
}
{
  // "Fix everything" after real icing: no stale trap keeps the airspeed wrong
  const { fm, sys, run } = flying({ ias: 100 });
  run(300, { ...clear, oat: -7, lwc: 1 });
  check('Pitot holds ice before the repair', sys.pitotIce >= 1 && sys.trapPitot !== null);
  sys.repair(); run(2);
  check('Repair clears accumulated pitot and carb ice', sys.pitotIce === 0 && sys.carbIce === 0 && sys.trapPitot === null);
  check('ASI reads truth immediately after repair', Math.abs(sys.ind.ias - fm.out.ias) / KT < 5);
}

// ---- static blockage: altimeter and VSI freeze as one, and unfreeze together
{
  const { fm, sys, ap, run } = flying();
  run(30);
  const frozen = fm.out.altInd;
  sys.fail('static'); run(5);
  ap.alt += 300; run(40);
  check('Blocked static freezes the altimeter', Math.abs(sys.ind.altInd - frozen) / FT < 15);
  check('Blocked static pins the VSI at zero', Math.abs(sys.ind.vsInd) < 0.05);
  sys.repair(); run(30);
  check('Altimeter and VSI recover together after the static port clears',
    Math.abs(sys.ind.altInd - fm.out.altInd) / FT < 25 && Math.abs(sys.ind.vsInd - fm.out.vsInd) < 0.5);
}

// ---- one shared stall state for the panel light and the aural horn
{
  const fm = new FlightModel(stillAir);
  fm.reset({ alt: 2000, speed: 60 * KT, pitch: 0.05, throttle: 0.08 });
  const sys = new Systems(fm);
  let warned = 0, mismatch = 0;
  for (let i = 0; i < 8 / DT; i++) {
    fm.ctl.pitch = 1; fm.step(DT); sys.update(DT, clear);
    if (fm.out.stallWarn > 0.3) warned++;
    if (sys.ind.stall !== (fm.out.stallWarn > 0.3)) mismatch++;
  }
  check('Stall annunciator flag follows the wing stall switch', warned > 100 && mismatch === 0,
    `warned ${warned} steps, mismatches ${mismatch}`);
  for (let i = 0; i < 30 / DT; i++) { fm.ctl.pitch = 0; fm.ctl.throttle = 0.7; fm.step(DT); sys.update(DT, clear); }
  check('Stall flag clears on recovery', !sys.ind.stall && fm.out.stallWarn <= 0.3);
}

// ---- a restart leaves nothing of the previous flight behind, and restarts do not drift
{
  const { fm, sys, run } = flying();
  run(60);
  sys.fail('vacuum'); sys.fail('alternator'); sys.fail('pitot'); sys.fail('oil');
  run(400, { ...clear, oat: -7, lwc: 1 });
  check('The first flight has accumulated faults and ice', Object.keys(sys.failed).length >= 3 && sys.ice > 0.3);
  fm.reset({ alt: 1500, speed: 95 * KT, pitch: 0.03, throttle: 0.65 });
  sys.reset();
  check('Restart clears faults, ice, traps and the seizure timer',
    Object.keys(sys.failed).length === 0 && sys.ice === 0 && sys.pitotIce === 0 && sys.carbIce === 0 &&
    sys.trapPitot === null && sys.trapStatic === null && !sys.seized && !sys.seizeT && sys.oilLeft === 1);
  check('Restart restores battery, gyro and the warning flags',
    sys.soc === 1 && sys.volts === 28 && sys.attErr[0] === 0 && sys.attErr[1] === 0 && sys.hdgErr === 0 &&
    !sys.ind.lowVac && !sys.ind.lowVolts && !sys.ind.tcFlag && !sys.ind.stall && sys.events.length === 0);
  run(120);
  check('The second flight stays clean', Object.keys(sys.failed).length === 0 && sys.ice === 0 && !sys.ind.lowVac && !sys.ind.lowVolts);
}
{
  // many restarts in a row: nothing accumulates
  const fm = new FlightModel(stillAir);
  const sys = new Systems(fm), ap = new Autopilot(fm);
  for (let flight = 0; flight < 12; flight++) {
    fm.reset({ alt: 1500, speed: 95 * KT, pitch: 0.03, throttle: 0.65 });
    sys.reset(); ap.engage('alt');
    sys.fail('vacuum'); sys.fail('engine');
    for (let i = 0; i < 60 / DT; i++) { ap.update(DT); fm.step(DT); sys.update(DT, flight % 2 ? { ...clear, oat: -7, lwc: 1 } : clear); }
  }
  fm.reset({ alt: 1500, speed: 95 * KT, pitch: 0.03, throttle: 0.65 });
  sys.reset();
  check('Twelve restart cycles carry no state over',
    Object.keys(sys.failed).length === 0 && sys.ice === 0 && sys.pitotIce === 0 && sys.soc === 1 &&
    sys.attErr[0] === 0 && sys.attErr[1] === 0 && sys.events.length === 0 && !sys.seizeT);
}

const pad = (s, n) => String(s).padEnd(n);
let bad = 0;
for (const r of rows) { if (!r.ok) bad++; console.log(`${r.ok ? '  ok  ' : ' MISS '}${pad(r.name, 76)}${typeof r.want === 'number' && r.unit !== '' && !isNaN(r.got) && r.want !== 1 ? pad(r.got.toFixed(1), 8) + pad(r.want, 6) : ''}${r.unit}`); }
console.log(`\n${rows.length - bad}/${rows.length}\n`);
