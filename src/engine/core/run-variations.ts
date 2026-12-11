/**
 * Same-map run variations + enemy telegraph readability tuning.
 *
 * Resolve once at boot from URL (`?seed=&pressure=&mood=`) and/or RNG so two
 * Berth 4 deploys can feel different without a second authored level.
 * Compatible with `handfeel` (separate table; no coupling).
 *
 * Runtime: `window.__runVariations` / `__patchRunVariations` / `__resetRunVariations`.
 */

export type PressureProfile = 'calm' | 'standard' | 'hot';
export type MoodProfile = 'clear' | 'wet' | 'storm';

export type WaveSpec = { spotter: number; lurcher: number };

export type TelegraphFeel = {
  /** Shared cone idle gain (also floor while not flaring). */
  coneIdleGain: number;
  /** Cone gain at full telegraph flare. */
  coneTeleGain: number;
  coneIdleColor: readonly [number, number, number];
  coneTeleColor: readonly [number, number, number];
  /** Eye/lens brightness multiplier from flare (spotter). */
  flareEyeBoostSpotter: number;
  /** Eye/lens brightness multiplier from flare (lurcher). */
  flareEyeBoostLurcher: number;
  /** Flare ramp rate while in telegraph state. */
  flareTeleRampSpotter: number;
  flareTeleRampLurcher: number;
  spotterTelegraphSec: number;
  lurcherTelegraphSec: number;
  lurcherMeleeTelegraphSec: number;
  audioGain: number;
  audioMeleeGain: number;
};

export type PressureFeel = {
  profile: PressureProfile;
  patrol: { spotter: number; lurcher: number };
  waves: WaveSpec[];
  maxAlive: number;
  spawnStagger: number;
  pursuitEvery: number;
  pursuitExtra: number;
  pursuitMinAlive: number;
};

export type MoodFeel = {
  profile: MoodProfile;
  /** Multiplier applied to quality.rain at boot. */
  rainScale: number;
  wetnessOutdoor: number;
  wetnessIndoor: number;
  /** Sky cloud-cover offset (positive = more clouds); see gpu/sky.ts SkyParams.weather. */
  cloudCover: number;
  /** Overcast 0..1: flat gray sky, sun disk hidden, dimmer sun and ambient (render/index.ts). */
  overcast: number;
};

export type LayoutFeel = {
  /** Max |xz| jitter (metres) applied to relay objectives + meshes. */
  relayJitterM: number;
};

export type RunVariationsConfig = {
  telegraph: TelegraphFeel;
  pressure: PressureFeel;
  mood: MoodFeel;
  layout: LayoutFeel;
  /** Effective seed used for profile picks / layout (echo of boot rng seed). */
  seed: number;
};

export type RunVariationsPatch = {
  telegraph?: Partial<TelegraphFeel>;
  pressure?: Partial<Omit<PressureFeel, 'patrol' | 'waves'>> & {
    patrol?: Partial<PressureFeel['patrol']>;
    waves?: WaveSpec[];
  };
  mood?: Partial<MoodFeel>;
  layout?: Partial<LayoutFeel>;
  seed?: number;
};

const PRESSURE_PRESETS: Record<PressureProfile, Omit<PressureFeel, 'profile'>> = {
  calm: {
    patrol: { spotter: 1, lurcher: 1 },
    waves: [
      { spotter: 2, lurcher: 1 },
      { spotter: 2, lurcher: 1 },
      { spotter: 3, lurcher: 2 },
    ],
    maxAlive: 7,
    spawnStagger: 1.05,
    pursuitEvery: 9,
    pursuitExtra: 3,
    pursuitMinAlive: 3,
  },
  standard: {
    patrol: { spotter: 2, lurcher: 1 },
    waves: [
      { spotter: 3, lurcher: 1 },
      { spotter: 3, lurcher: 2 },
      { spotter: 4, lurcher: 3 },
    ],
    maxAlive: 9,
    spawnStagger: 0.85,
    pursuitEvery: 7,
    pursuitExtra: 5,
    pursuitMinAlive: 4,
  },
  hot: {
    patrol: { spotter: 2, lurcher: 2 },
    waves: [
      { spotter: 3, lurcher: 2 },
      { spotter: 4, lurcher: 2 },
      { spotter: 5, lurcher: 3 },
    ],
    maxAlive: 11,
    spawnStagger: 0.65,
    pursuitEvery: 5.5,
    pursuitExtra: 7,
    pursuitMinAlive: 5,
  },
};

const MOOD_PRESETS: Record<MoodProfile, Omit<MoodFeel, 'profile'>> = {
  // wet = legacy sky (cloudCover 0, not overcast); clear = fewer clouds; storm = heavy overcast
  clear: {
    rainScale: 0.55,
    wetnessOutdoor: 0.72,
    wetnessIndoor: 0.28,
    cloudCover: -0.2,
    overcast: 0,
  },
  wet: { rainScale: 1, wetnessOutdoor: 1, wetnessIndoor: 0.3, cloudCover: 0, overcast: 0 },
  storm: {
    rainScale: 1.35,
    wetnessOutdoor: 1,
    wetnessIndoor: 0.4,
    cloudCover: 0.2,
    overcast: 0.9,
  },
};

/** Readable telegraph defaults (longer wind-up, hotter cone / eyes than legacy). */
export const defaultTelegraph: TelegraphFeel = {
  coneIdleGain: 0.16,
  coneTeleGain: 0.55,
  coneIdleColor: [1, 0.9, 0.74],
  coneTeleColor: [1, 0.42, 0.12],
  flareEyeBoostSpotter: 4.2,
  flareEyeBoostLurcher: 4.6,
  flareTeleRampSpotter: 5.5,
  flareTeleRampLurcher: 6.2,
  spotterTelegraphSec: 0.72,
  lurcherTelegraphSec: 0.68,
  lurcherMeleeTelegraphSec: 0.36,
  audioGain: 1.25,
  audioMeleeGain: 0.9,
};

export const defaultRunVariations: RunVariationsConfig = {
  telegraph: { ...defaultTelegraph },
  pressure: { profile: 'standard', ...PRESSURE_PRESETS.standard },
  mood: { profile: 'wet', ...MOOD_PRESETS.wet },
  layout: { relayJitterM: 1.8 },
  seed: 4_207,
};

type MutableRun = {
  telegraph: TelegraphFeel;
  pressure: PressureFeel;
  mood: MoodFeel;
  layout: LayoutFeel;
  seed: number;
};

const copyWaves = (waves: readonly WaveSpec[]): WaveSpec[] =>
  waves.map((w) => ({ spotter: w.spotter, lurcher: w.lurcher }));

const assignAll = (target: MutableRun, src: RunVariationsConfig): void => {
  Object.assign(target.telegraph, src.telegraph);
  Object.assign(target.pressure, {
    ...src.pressure,
    patrol: { ...src.pressure.patrol },
    waves: copyWaves(src.pressure.waves),
  });
  target.pressure.patrol = { ...src.pressure.patrol };
  target.pressure.waves = copyWaves(src.pressure.waves);
  Object.assign(target.mood, src.mood);
  Object.assign(target.layout, src.layout);
  target.seed = src.seed;
};

export const runVariations: RunVariationsConfig = {
  telegraph: { ...defaultTelegraph },
  pressure: {
    profile: 'standard',
    ...PRESSURE_PRESETS.standard,
    patrol: { ...PRESSURE_PRESETS.standard.patrol },
    waves: copyWaves(PRESSURE_PRESETS.standard.waves),
  },
  mood: { profile: 'wet', ...MOOD_PRESETS.wet },
  layout: { ...defaultRunVariations.layout },
  seed: defaultRunVariations.seed,
};

type Listener = (next: RunVariationsConfig) => void;
const listeners = new Set<Listener>();
const notify = (): void => {
  for (const fn of listeners) {
    fn(runVariations);
  }
};

export const resetRunVariations = (): RunVariationsConfig => {
  assignAll(runVariations as MutableRun, defaultRunVariations);
  notify();
  return runVariations;
};

export const patchRunVariations = (patch: RunVariationsPatch): RunVariationsConfig => {
  const live = runVariations as MutableRun;
  if (patch.telegraph) {
    Object.assign(live.telegraph, patch.telegraph);
  }
  if (patch.pressure) {
    const { patrol, waves, ...rest } = patch.pressure;
    Object.assign(live.pressure, rest);
    if (patrol) {
      Object.assign(live.pressure.patrol, patrol);
    }
    if (waves) {
      live.pressure.waves = copyWaves(waves);
    }
  }
  if (patch.mood) {
    Object.assign(live.mood, patch.mood);
  }
  if (patch.layout) {
    Object.assign(live.layout, patch.layout);
  }
  if (typeof patch.seed === 'number' && Number.isFinite(patch.seed)) {
    live.seed = patch.seed;
  }
  notify();
  return runVariations;
};

const isPressure = (value: string): value is PressureProfile =>
  value === 'calm' || value === 'standard' || value === 'hot';

const isMood = (value: string): value is MoodProfile =>
  value === 'clear' || value === 'wet' || value === 'storm';

const pick = <T extends string>(items: readonly T[], unitRandom: number): T => {
  const idx = Math.min(items.length - 1, Math.max(0, Math.floor(unitRandom * items.length)));
  return items[idx] as T;
};

export type ResolveRunInput = {
  readonly params?: Record<string, string | undefined>;
  readonly seed?: number;
  /** Unit random in [0,1) — typically `rng()`. */
  readonly unitRandom?: () => number;
};

/**
 * Build a full config from URL knobs + optional RNG picks when omitted.
 * Does not mutate the live table — call `applyRunVariations` for that.
 */
export const resolveRunVariations = (input: ResolveRunInput = {}): RunVariationsConfig => {
  const params = input.params ?? {};
  const seedRaw = input.seed ?? Number(params['seed']);
  const seed = Number.isFinite(seedRaw) && seedRaw ? Number(seedRaw) : defaultRunVariations.seed;
  const rand = input.unitRandom ?? (() => 0.5);

  const pressureParam = params['pressure'];
  const moodParam = params['mood'];
  const pressure: PressureProfile = isPressure(String(pressureParam ?? ''))
    ? (pressureParam as PressureProfile)
    : pick(['calm', 'standard', 'hot'] as const, rand());
  const mood: MoodProfile = isMood(String(moodParam ?? ''))
    ? (moodParam as MoodProfile)
    : pick(['clear', 'wet', 'storm'] as const, rand());

  const pressureBody = PRESSURE_PRESETS[pressure];
  const moodBody = MOOD_PRESETS[mood];

  let relayJitterM = defaultRunVariations.layout.relayJitterM;
  const jitterParam = params['relayJitter'];
  if (jitterParam !== undefined && jitterParam !== '') {
    const parsed = Number(jitterParam);
    if (Number.isFinite(parsed)) {
      relayJitterM = Math.max(0, Math.min(4, parsed));
    }
  }

  return {
    telegraph: { ...defaultTelegraph },
    pressure: {
      profile: pressure,
      ...pressureBody,
      patrol: { ...pressureBody.patrol },
      waves: copyWaves(pressureBody.waves),
    },
    mood: { profile: mood, ...moodBody },
    layout: { relayJitterM },
    seed,
  };
};

/** Write resolved config into the live table and notify listeners. */
export const applyRunVariations = (resolved: RunVariationsConfig): RunVariationsConfig => {
  assignAll(runVariations as MutableRun, resolved);
  notify();
  return runVariations;
};

export type RelayLike = {
  pos: { x: number; y: number; z: number };
  object?: { position: { x: number; y: number; z: number } } | null;
};

/**
 * Deterministic-ish lateral jitter for relays (same delta on pos + mesh).
 * Keeps Y; clamps jitter to ±relayJitterM.
 */
export const jitterRelays = (
  relays: readonly RelayLike[],
  rng: () => number,
  jitterM: number = runVariations.layout.relayJitterM,
): void => {
  const span = Math.max(0, jitterM);
  if (span <= 0) {
    return;
  }
  for (const relay of relays) {
    const dx = (rng() - 0.5) * 2 * span;
    const dz = (rng() - 0.5) * 2 * span;
    relay.pos.x += dx;
    relay.pos.z += dz;
    const obj = relay.object;
    if (obj?.position) {
      obj.position.x += dx;
      obj.position.z += dz;
    }
  }
};

/** Lerp RGB tuple by t in [0,1]. */
export const lerpTeleColor = (
  idle: readonly [number, number, number],
  tele: readonly [number, number, number],
  t: number,
): [number, number, number] => {
  const u = Math.min(1, Math.max(0, t));
  return [
    idle[0] + (tele[0] - idle[0]) * u,
    idle[1] + (tele[1] - idle[1]) * u,
    idle[2] + (tele[2] - idle[2]) * u,
  ];
};

export const coneGainForFlare = (flare: number): number => {
  const tele = runVariations.telegraph;
  const t = Math.min(1, Math.max(0, flare));
  return tele.coneIdleGain + (tele.coneTeleGain - tele.coneIdleGain) * t;
};
