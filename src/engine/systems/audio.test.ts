import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../core/prelude';
import { GameEvents } from '../core/events';
import type { GameContext } from '../context';
import { createAudioRuntime } from './audio';
import { fxRenderSound } from './fx-synth/bank';

type FakeParam = {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
};

function createParam(value = 0): FakeParam {
  const p: FakeParam = {
    value,
    setValueAtTime: vi.fn((v: number) => {
      p.value = v;
    }),
    setTargetAtTime: vi.fn((v: number) => {
      p.value = v;
    }),
    cancelScheduledValues: vi.fn(),
  };
  return p;
}

function createFakeAudioContext() {
  const panners: Array<{
    panningModel: string;
    distanceModel: string;
    refDistance: number;
    rolloffFactor: number;
    maxDistance: number;
    coneInnerAngle: number;
    positionX: FakeParam;
    positionY: FakeParam;
    positionZ: FakeParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const filters: Array<{
    type: string;
    frequency: FakeParam;
    Q: FakeParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const sources: Array<{
    buffer: unknown;
    loop: boolean;
    playbackRate: FakeParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
  }> = [];

  const fakeCtx = {
    state: 'running',
    sampleRate: 44100,
    currentTime: 1,
    destination: { connect: vi.fn() },
    listener: {
      positionX: createParam(),
      positionY: createParam(),
      positionZ: createParam(),
      forwardX: createParam(),
      forwardY: createParam(),
      forwardZ: createParam(-1),
      upX: createParam(),
      upY: createParam(1),
      upZ: createParam(),
    },
    resume: vi.fn(async () => undefined),
    suspend: vi.fn(async () => undefined),
    createBuffer(channels: number, length: number, sampleRate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (ch: number) => data[ch]!,
      };
    },
    createGain() {
      return {
        gain: createParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    },
    createDynamicsCompressor() {
      return {
        threshold: createParam(),
        knee: createParam(),
        ratio: createParam(),
        attack: createParam(),
        release: createParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    },
    createBiquadFilter() {
      const f = {
        type: 'lowpass',
        frequency: createParam(20000),
        Q: createParam(0.5),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(f);
      return f;
    },
    createConvolver() {
      return {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    },
    createWaveShaper() {
      return {
        curve: null,
        oversample: 'none',
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    },
    createPanner() {
      const panner = {
        panningModel: 'equalpower',
        distanceModel: 'inverse',
        refDistance: 3,
        rolloffFactor: 0.6,
        maxDistance: 400,
        coneInnerAngle: 360,
        positionX: createParam(0),
        positionY: createParam(0),
        positionZ: createParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(panner);
      return panner;
    },
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        playbackRate: createParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        addEventListener: vi.fn(),
      };
      sources.push(src);
      return src;
    },
  };
  return { fakeCtx, panners, sources, filters };
}

describe('audio runtime regressions', () => {
  it('routes positioned world one-shots to spatial panners and unpositioned ones to non-spatial near pool', () => {
    const { fakeCtx, panners } = createFakeAudioContext();
    const events = createEventBus();
    const ctx: GameContext = { params: {}, events };
    const audio = createAudioRuntime(
      ctx,
      fakeCtx as unknown as Parameters<typeof createAudioRuntime>[1],
      null,
    );

    // Positioned world sound must set panner coordinates on a spatial voice
    const okSpatial = audio.play('shell_bounce', { pos: { x: 12, y: 2, z: -8 }, gain: 0.8 });
    expect(okSpatial).toBe(true);
    const positioned = panners.find(
      (p) => p.positionX.value === 12 && p.positionY.value === 2 && p.positionZ.value === -8,
    );
    expect(positioned).toBeDefined();

    // Unpositioned world sound must not allocate/update a spatial panner to (0,0,0)
    const before = panners.map((p) => [p.positionX.value, p.positionY.value, p.positionZ.value]);
    const okNear = audio.play('shell_bounce', { gain: 0.8 });
    expect(okNear).toBe(true);
    const after = panners.map((p) => [p.positionX.value, p.positionY.value, p.positionZ.value]);
    expect(after).toEqual(before);
  });

  it('stops relay_hum loops cleanly on ObjectiveDone and GameState restart without leaking', () => {
    const { fakeCtx } = createFakeAudioContext();
    const events = createEventBus();
    const ctx: GameContext = {
      params: {},
      events,
      level: {
        objectives: [
          { id: 'feed_a', pos: { x: 5, y: 0, z: 3 } },
          { id: 'feed_b', pos: { x: -4, y: 0, z: 9 } },
        ],
      },
    };
    const audio = createAudioRuntime(
      ctx,
      fakeCtx as unknown as Parameters<typeof createAudioRuntime>[1],
      null,
    );

    events.emit(GameEvents.GameState, { state: 'playing' });
    const loopsAfterStart = audio.debug().loops;
    expect(loopsAfterStart).toBeGreaterThanOrEqual(2);

    events.emit(GameEvents.ObjectiveDone, { id: 'feed_a', index: 0 });
    // Stopping relay_hum must succeed (previously threw on undefined pe.h, leaking the loop)
    expect(audio.debug().loops).toBe(loopsAfterStart - 1);

    // Returning to intro and starting again must stop previous relay loops without leaking
    events.emit(GameEvents.GameState, { state: 'intro' });
    events.emit(GameEvents.GameState, { state: 'playing' });
    expect(audio.debug().loops).toBe(loopsAfterStart);
  });

  it('plays each weapon its own shot sound and falls back to the rifle for unknown ids', () => {
    const { fakeCtx, sources } = createFakeAudioContext();
    const events = createEventBus();
    const ctx: GameContext = { params: {}, events };
    createAudioRuntime(ctx, fakeCtx as unknown as Parameters<typeof createAudioRuntime>[1], null);

    const cases: Array<[string | undefined, string]> = [
      ['tr4', 'ak_shot'],
      ['vx9', 'smg_shot'],
      ['m87', 'shotgun_shot'],
      ['p12', 'pistol_shot'],
      ['awm', 'sniper_shot'],
      ['zz1', 'rifle_shot'],
      [undefined, 'rifle_shot'],
    ];
    let variant = 0;
    for (const [weaponId, sound] of cases) {
      variant = (variant + 1) & 3;
      const before = sources.length;
      events.emit(GameEvents.WeaponFire, { weaponId, shotPitch: 1, shotGain: 1 });
      const shot = sources[before];
      expect(shot, String(weaponId)).toBeDefined();
      const buffer = shot!.buffer as { getChannelData(ch: number): Float32Array };
      const expected = fxRenderSound(sound, variant)!.channels[0]!;
      const played = buffer.getChannelData(0);
      expect(played.length, String(weaponId)).toBe(expected.length);
      expect(played.subarray(0, 256), String(weaponId)).toEqual(expected.subarray(0, 256));
    }
  });

  it('tracks enemy velocity as finite speed (never NaN) for loop pitch modulation', () => {
    const { fakeCtx, sources } = createFakeAudioContext();
    const events = createEventBus();
    const enemy = { alive: true, type: 'spotter', pos: { x: 2, y: 4, z: 2 } };
    const ctx: GameContext = {
      params: {},
      events,
      enemies: { list: [enemy] },
    };
    const audio = createAudioRuntime(
      ctx,
      fakeCtx as unknown as Parameters<typeof createAudioRuntime>[1],
      null,
    );

    events.emit(GameEvents.EnemySpawn, { enemy });
    // First update opens the enemy loop; second update moves enemy and modulates pitch
    audio.update(0.3);
    enemy.pos.x += 3;
    audio.update(0.1);

    expect(audio.debug().tracked).toBe(1);
    for (const src of sources) {
      expect(Number.isFinite(src.playbackRate.value)).toBe(true);
    }
  });

  it('defers starting loop sources while AudioContext is suspended and flushes once running', async () => {
    const { fakeCtx, sources } = createFakeAudioContext();
    fakeCtx.state = 'suspended';
    const events = createEventBus();
    const ctx: GameContext = { params: {}, events };
    const audio = createAudioRuntime(
      ctx,
      fakeCtx as unknown as Parameters<typeof createAudioRuntime>[1],
      null,
    );
    const bootBuffers = audio.debug().buffers;

    // Wait for background synth to finish at least 4 queued buffers (covering ambient loops) while suspended
    const deadline = Date.now() + 2500;
    while (audio.debug().buffers < bootBuffers + 4 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(audio.debug().buffers).toBeGreaterThanOrEqual(bootBuffers + 4);
    // No loop source should have started while AudioContext is suspended (avoids Chrome autoplay warnings)
    expect(sources.length).toBe(0);

    fakeCtx.state = 'running';
    audio.update(0.016);
    expect(sources.length).toBeGreaterThanOrEqual(1);
    for (const src of sources) {
      expect(src.start).toHaveBeenCalled();
    }
  });

  it('attenuates lowpass frequency on occluded spatial world one-shots via physics.lineOfSight', () => {
    const { fakeCtx, filters } = createFakeAudioContext();
    const events = createEventBus();
    const lineOfSight = vi.fn(() => false);
    const ctx: GameContext = {
      params: {},
      events,
      physics: { lineOfSight },
    };
    const audio = createAudioRuntime(
      ctx,
      fakeCtx as unknown as Parameters<typeof createAudioRuntime>[1],
      null,
    );

    const ok = audio.play('shell_bounce', { pos: { x: 10, y: 1.7, z: 0 }, gain: 1 });
    expect(ok).toBe(true);
    expect(lineOfSight).toHaveBeenCalledTimes(1);
    expect(filters.some((f) => f.frequency.value === 1650)).toBe(true);
  });
});
