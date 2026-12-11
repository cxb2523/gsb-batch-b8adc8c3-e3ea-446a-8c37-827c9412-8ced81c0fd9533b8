/**
 * Per-weapon gunshot generators (AK, SMG, shotgun, pistol, sniper) and the bolt-action cycle.
 * The 5.56 `genRifleShot` stays in weapons.ts.
 */
import {
  allocSamples,
  chirpTone,
  mixAt,
  noiseBurst,
  partialRing,
  scaleBuffer,
  scrapeNoise,
  tanhLimit,
  type Rand,
} from './dsp';

const SMG_PITCH = [1, 1.04, 0.965, 1.02] as const;
const SMG_TONE = [1, 0.92, 1.08, 1.03] as const;

/** VX-9 PDW: tight high-mid crack, almost no low end, gone within one 62 ms cycle at 960 rpm. */
export function genSmgShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = SMG_PITCH[variant & 3] ?? 1;
  const tone = SMG_TONE[variant & 3] ?? 1;
  const out = allocSamples(sampleRate, 0.2);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.008, 7e-4, { hpFreq: 3_400 * tone }),
    0,
    2.4,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.07, 0.011, { hpFreq: 900, lpFreq: 7_500, att: 5e-4 }),
    1e-4,
    1.4,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.04, 0.005, { bpFreq: 1_650 * pitch, q: 2.6, att: 4e-4 }),
    0,
    0.95,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.05, 240 * pitch, 110 * pitch, 0.01, 0.009, 0.002),
    0,
    0.22,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.07, 0.01, { hpFreq: 5_800 }), 5e-4, 0.3, sampleRate);

  const clack = 0.021 + (variant - 1.5) * 0.001;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.03,
      [
        [3_050 * pitch, 0.004, 1],
        [4_700 * pitch, 0.003, 0.6],
        [1_650 * pitch, 0.006, 0.4],
      ],
      rand,
    ),
    clack,
    0.2,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.008, 0.0012, { bpFreq: 3_800, q: 1.4 }),
    clack,
    0.22,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.5), 2.6);
}

const SHOTGUN_PITCH = [1, 0.95, 1.05] as const;
const SHOTGUN_TONE = [1, 1.1, 0.92] as const;

/** M87 12-gauge: low sub boom and chest thump under a broadband blast with a long dark body. */
export function genShotgunShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = SHOTGUN_PITCH[variant % 3] ?? 1;
  const tone = SHOTGUN_TONE[variant % 3] ?? 1;
  const out = allocSamples(sampleRate, 0.6);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.016, 0.0016, { hpFreq: 1_600 * tone }),
    0,
    1.8,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.12, 0.014, { hpFreq: 140, lpFreq: 6_500, att: 8e-4 }),
    0,
    1.9,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.32, 105 * pitch, 36 * pitch, 0.04, 0.075, 0.0025),
    0,
    1.25,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.12, 230 * pitch, 72 * pitch, 0.014, 0.026, 0.0012),
    0,
    0.8,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.5, 0.075, {
      hpFreq: 110 * pitch,
      lpFreq: 1_500 * pitch * tone,
      att: 0.002,
    }),
    0,
    1.8,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.18, 0.03, { bpFreq: 420 * pitch, q: 1.6, att: 0.0015 }),
    0,
    0.9,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.22, 0.04, { hpFreq: 4_000 }), 0.001, 0.26, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [1_180 * pitch, 0.03, 1],
        [2_640 * pitch, 0.02, 0.5],
      ],
      rand,
    ),
    0.004,
    0.06,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.4), 1.8);
}

const PISTOL_PITCH = [1, 1.035, 0.97, 1.015] as const;
const PISTOL_TONE = [1, 0.94, 1.07, 1.02] as const;

/** P12 9 mm: snappy mid pop, small thump, slide tick and return; shorter tail than the rifle. */
export function genPistolShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = PISTOL_PITCH[variant & 3] ?? 1;
  const tone = PISTOL_TONE[variant & 3] ?? 1;
  const out = allocSamples(sampleRate, 0.26);

  mixAt(out, noiseBurst(sampleRate, rand, 0.01, 9e-4, { hpFreq: 2_200 * tone }), 0, 2, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.06, 0.008, { bpFreq: 1_100 * pitch, q: 1.8, att: 5e-4 }),
    0,
    1.3,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.14, 0.017, {
      hpFreq: 350,
      lpFreq: 3_200 * pitch * tone,
      att: 8e-4,
    }),
    0,
    1.4,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.07, 190 * pitch, 70 * pitch, 0.012, 0.016, 0.0015),
    0,
    0.45,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.08, 0.014, { hpFreq: 5_000 }), 5e-4, 0.2, sampleRate);

  const slide = 0.018 + (variant - 1.5) * 0.001;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.04,
      [
        [2_600 * pitch, 0.005, 1],
        [4_100 * pitch, 0.004, 0.6],
        [1_250 * pitch, 0.008, 0.4],
      ],
      rand,
    ),
    slide,
    0.22,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.01, 0.0015, { bpFreq: 3_400, q: 1.2 }),
    slide,
    0.22,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.04,
      [
        [2_100 * pitch, 0.006, 1],
        [3_300 * pitch, 0.004, 0.5],
      ],
      rand,
    ),
    slide + 0.022,
    0.16,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.48), 2.1);
}

const AK_PITCH = [1, 0.96, 1.04, 0.985] as const;
const AK_TONE = [1, 1.08, 0.93, 1.03] as const;

/** AK 7.62x39: a lower, barkier crack than the 5.56 rifle, a heavy 150-400 Hz body, gritty mids, a long-stroke carrier slap. */
export function genAkShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = AK_PITCH[variant & 3] ?? 1;
  const tone = AK_TONE[variant & 3] ?? 1;
  const out = allocSamples(sampleRate, 0.36);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.0011, { hpFreq: 1_900 * tone }),
    0,
    1.9,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.03, 0.004, { hpFreq: 700, lpFreq: 6_000 }),
    2e-4,
    1.1,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.16, 140 * pitch, 44 * pitch, 0.03, 0.045, 0.0025),
    0,
    1.05,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.18, 0.04, { bpFreq: 260 * pitch, q: 1.1, att: 0.0012 }),
    0,
    1.5,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.24, 0.034, {
      hpFreq: 180 * pitch,
      lpFreq: 1_900 * pitch * tone,
      att: 0.0012,
    }),
    0,
    1.7,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.08, 0.018, { bpFreq: 950 * pitch, q: 1.6, att: 0.001 }),
    0,
    0.85,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.18, 0.04, { hpFreq: 4_200 }), 0.001, 0.22, sampleRate);

  // The heavy piston carrier slams back, then strips the next round and slaps home.
  const slap = 0.03 + (variant - 1.5) * 0.0015;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.06,
      [
        [1_480 * pitch, 0.009, 1],
        [2_360 * pitch, 0.007, 0.7],
        [3_900 * pitch, 0.004, 0.4],
        [610 * pitch, 0.016, 0.6],
      ],
      rand,
    ),
    slap,
    0.3,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.016, 0.003, { bpFreq: 1_900, q: 0.9 }),
    slap,
    0.36,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.06,
      [
        [1_240 * pitch, 0.01, 1],
        [2_050 * pitch, 0.007, 0.6],
        [480 * pitch, 0.022, 0.6],
      ],
      rand,
    ),
    slap + 0.036,
    0.22,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.0025, { bpFreq: 1_600, q: 1 }),
    slap + 0.036,
    0.2,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.46), 2.6);
}

const SNIPER_PITCH = [1, 0.95, 1.05] as const;
const SNIPER_TONE = [1, 1.1, 0.92] as const;

/** AWM .338 Lapua: huge crack over a deep boom, the muzzle brake's delayed side blasts, a long rolling tail. */
export function genSniperShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = SNIPER_PITCH[variant % 3] ?? 1;
  const tone = SNIPER_TONE[variant % 3] ?? 1;
  const out = allocSamples(sampleRate, 1.3);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.02, 0.0016, { hpFreq: 1_700 * tone }),
    0,
    1.7,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.14, 0.018, { hpFreq: 90, lpFreq: 5_000, att: 8e-4 }),
    0,
    2,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.8, 78 * pitch, 26 * pitch, 0.07, 0.15, 0.003),
    0,
    1.7,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.2, 190 * pitch, 55 * pitch, 0.018, 0.04, 0.0015),
    0,
    0.9,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 1, 0.16, {
      hpFreq: 50 * pitch,
      lpFreq: 850 * pitch * tone,
      att: 0.003,
    }),
    0,
    2,
    sampleRate,
  );

  // Muzzle brake: gas vented sideways reaches the shooter a few ms late, then bounces off the ground.
  const brake: ReadonlyArray<readonly [number, number, number]> = [
    [0.004, 0.006, 1],
    [0.0095, 0.007, 0.75],
    [0.017, 0.008, 0.5],
    [0.031, 0.012, 0.32],
  ];
  for (const [delay, decay, gain] of brake) {
    mixAt(
      out,
      noiseBurst(sampleRate, rand, decay * 6, decay, { hpFreq: 260, lpFreq: 6_500, att: 3e-4 }),
      delay,
      gain,
      sampleRate,
    );
  }
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.25, 0.05, { hpFreq: 150, lpFreq: 1_800, att: 0.004 }),
    0.055,
    0.6,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 1.15, 0.32, { lpFreq: 520 * tone, att: 0.03 }),
    0.02,
    0.7,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.3, 0.06, { hpFreq: 3_800 }), 0.002, 0.18, sampleRate);

  return tanhLimit(scaleBuffer(out, 0.36), 1.7);
}

/**
 * Bolt-action cycle timeline (seconds from the clip start), shared by every variant so the
 * animation can sync: lift click, rearward stop, forward stop, lock-down clack.
 */
const BOLT_CYCLE_CLICKS = { lift: 0, back: 0.34, forward: 0.62, lock: 0.76 } as const;
const BOLT_CYCLE_PITCH = [1, 1.04] as const;

/** AWM bolt manipulation: lift, slide back against the spring, push forward, lock down; ~0.9 s. */
export function genBoltCycle(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = BOLT_CYCLE_PITCH[variant & 1] ?? 1;
  const { lift, back, forward, lock } = BOLT_CYCLE_CLICKS;
  const out = allocSamples(sampleRate, 0.9);

  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [3_200 * pitch, 0.006, 1],
        [5_100 * pitch, 0.004, 0.6],
        [1_900 * pitch, 0.009, 0.45],
      ],
      rand,
    ),
    lift,
    0.55,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.0018, { bpFreq: 3_000, q: 1.1 }),
    lift,
    0.5,
    sampleRate,
  );

  // Pull back: metal on metal while the striker spring compresses, ending at the bolt stop.
  mixAt(
    out,
    scrapeNoise(sampleRate, rand, 0.2, 2_600 * pitch, 1_500 * pitch, 55),
    back - 0.2,
    0.55,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.18,
      [
        [1_420 * pitch, 0.05, 0.5],
        [1_445 * pitch, 0.05, 0.5],
        [2_980 * pitch, 0.03, 0.3],
      ],
      rand,
    ),
    back - 0.17,
    0.05,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.06,
      [
        [2_700 * pitch, 0.008, 1],
        [4_300 * pitch, 0.005, 0.6],
        [1_250 * pitch, 0.014, 0.5],
      ],
      rand,
    ),
    back,
    0.6,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.015, 0.0025, { hpFreq: 1_500 }),
    back,
    0.45,
    sampleRate,
  );

  // Push forward: a rising slide as the bolt strips and chambers the round.
  mixAt(
    out,
    scrapeNoise(sampleRate, rand, 0.15, 1_500 * pitch, 2_700 * pitch, 60),
    forward - 0.15,
    0.5,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.05,
      [
        [2_300 * pitch, 0.007, 1],
        [3_700 * pitch, 0.005, 0.5],
      ],
      rand,
    ),
    forward,
    0.5,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.012, 0.002, { bpFreq: 2_500, q: 1 }),
    forward,
    0.4,
    sampleRate,
  );

  // Lock down: the handle drops into its notch, a heavy clack with a short body.
  mixAt(out, noiseBurst(sampleRate, rand, 0.02, 0.0035, { hpFreq: 900 }), lock, 0.9, sampleRate);
  mixAt(
    out,
    chirpTone(sampleRate, 0.06, 260 * pitch, 110 * pitch, 0.012, 0.016),
    lock,
    0.6,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [1_150 * pitch, 0.022, 1],
        [2_320 * pitch, 0.016, 0.7],
        [3_750 * pitch, 0.01, 0.5],
      ],
      rand,
    ),
    lock,
    0.4,
    sampleRate,
  );

  return tanhLimit(out, 1.3);
}
