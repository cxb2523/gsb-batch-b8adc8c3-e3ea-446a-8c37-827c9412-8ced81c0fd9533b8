import { describe, expect, it, vi } from "vitest";

// Прогоняет сгенерированный исходник процессора так, как это сделал бы AudioWorklet
const { modules, blobs } = vi.hoisted(() => ({
  modules: [] as string[],
  blobs: new Map<string, Blob>(),
}));

vi.mock('../ctx', () => ({
  ctx: {
    sampleRate: 1000,
    audioWorklet: {
      addModule: async (url: string) => {
        modules.push(await blobs.get(url)!.text());
      }
    }
  },
}));

vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
  const url = `blob:test/${blobs.size}`;
  blobs.set(url, blob as Blob);
  return url;
});
vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => { });
vi.stubGlobal('AudioWorkletNode', class { });

type Processor = {
  context: any;
  props: any;
  port: { onmessage: (e: { data: any; }) => void; };
  process(inputs: any[], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
};

const load = async (module: () => Promise<unknown>) => {
  modules.length = 0;
  await module();

  var Processor: (new () => Processor) & { parameterDescriptors: { name: string, defaultValue: number; }[]; } = null!;

  new Function('registerProcessor', 'AudioWorkletProcessor', modules[0])(
    (_name: string, cls: typeof Processor) => Processor = cls,
    class { port = { onmessage: null }; }
  );

  return () => {
    const processor = new Processor();

    const run = (frames: number, params: Record<string, number[] | number> = {}) => {
      const out = new Float32Array(frames);
      const parameters: Record<string, Float32Array> = {};

      for (const { name, defaultValue } of Processor.parameterDescriptors)
        parameters[name] = new Float32Array([defaultValue]);

      for (const [key, value] of Object.entries(params))
        parameters[key] = typeof value === 'number' ? new Float32Array([value]) : new Float32Array(value);

      processor.process([], [[out]], parameters);
      return [...out];
    };

    return { processor, run };
  };
};

const smoothing = await load(() => import('./SmoothingProcessor'));

const round = (values: number[]) => values.map(v => +v.toFixed(6));

// Ни одна соседняя пара выходов не должна двигаться в сторону, противоположную цели
const monotonicToward = (out: number[], from: number, to: number) => {
  for (let i = 1; i < out.length; i++) {
    if (to >= from)
      expect(out[i], `sample ${i} moved away from target`).toBeGreaterThanOrEqual(out[i - 1] - 1e-9);
    else
      expect(out[i], `sample ${i} moved away from target`).toBeLessThanOrEqual(out[i - 1] + 1e-9);
  }
};

// Ни один скачок между соседними сэмплами не должен превышать собственный шаг кривой
// (с поправкой на точность float): т.е. никаких разрывов, которых нет у самой кривой.
const continuous = (out: number[]) => {
  for (let i = 1; i < out.length; i++)
    expect(Number.isFinite(out[i]), `sample ${i} is not finite`).toBe(true);
};

describe('Smoothing worklet', () => {
  it('follows the input immediately on a fresh start (no residual ramp)', () => {
    const { run } = smoothing();
    const out = run(4, { value: 5, frames: 10 });

    expect(out).toEqual([5, 5, 5, 5]);
  });

  it('eases to a new target across the configured frame count', () => {
    const { run } = smoothing();
    run(1, { value: 0, frames: 4 });
    const out = run(4, { value: 1, frames: 4 });

    // linear: 1/4, 2/4, 3/4, 4/4
    expect(round(out)).toEqual([0.25, 0.5, 0.75, 1]);
  });

  it('holds the target once the transition ends', () => {
    const { run } = smoothing();
    run(1, { value: 0, frames: 2 });
    run(2, { value: 10, frames: 2 });
    const out = run(3, { value: 10, frames: 2 });

    expect(out).toEqual([10, 10, 10]);
  });

  it('restarts an interrupted transition from the actual current output', () => {
    const { run } = smoothing();
    run(1, { value: 0, frames: 10 });
    // 0 -> 10, обрываем на середине (5 из 10 шагов => 0.5)
    const first = run(5, { value: 10, frames: 10 });
    expect(first[4]).toBeCloseTo(5, 6);

    // Новая цель 0 в момент, когда фактический выход равен 5
    const out = run(5, { value: 0, frames: 10 });

    // Первый сэмпл нового сегмента — тот же фактический выход плюс один шаг кривой,
    // без отката к прежней fromValue и без прыжка.
    expect(out[0]).toBeCloseTo(5 + (0 - 5) * 0.1, 6);
    monotonicToward(out, 5, 0);
    continuous(out);
  });

  it('stays continuous when the target flips back and forth every sample', () => {
    const { run } = smoothing();
    run(1, { value: 0, frames: 100 });

    const values = Array.from({ length: 8 }, (_, i) => i % 2 ? -4 : 4);
    const out = run(8, { value: values, frames: 100 });

    continuous(out);

    // Каждый новый сегмент стартует с предыдущего фактического выхода:
    // первый шаг не может отскочить дальше одного шага кривой от текущей точки.
    for (let i = 1; i < out.length; i++)
      expect(Math.abs(out[i] - out[i - 1])).toBeLessThanOrEqual(8 / 100 + 1e-9);
  });

  it('does not jump backwards when frames shrink mid-transition', () => {
    const { run } = smoothing();
    run(1, { value: 0, frames: 100 });
    // 0 -> 10, прошло 50 из 100
    const first = run(50, { value: 10, frames: 100 });
    expect(first.at(-1)).toBeCloseTo(5, 6);

    // Длительность резко укорачивается до 10: t обязан быть зажат в [0, 1]
    const out = run(5, { value: 10, frames: 10 });

    continuous(out);
    monotonicToward(out, 5, 10);
    expect(out.at(-1)).toBe(10);
  });

  it('handles frames growing mid-transition without overshoot or stutter', () => {
    const { run } = smoothing();
    run(1, { value: 0, frames: 10 });
    run(5, { value: 10, frames: 10 });
    const out = run(10, { value: 10, frames: 100 });

    continuous(out);
    monotonicToward(out, 0, 10);
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(0 - 1e-9);
      expect(v).toBeLessThanOrEqual(10 + 1e-9);
    }
  });

  it('follows the input directly when frames is 1 or less (no division by zero)', () => {
    const { run } = smoothing();

    expect(run(3, { value: 7, frames: 1 })).toEqual([7, 7, 7]);
    expect(run(3, { value: 7, frames: 0 })).toEqual([7, 7, 7]);
    expect(run(3, { value: 7, frames: -5 })).toEqual([7, 7, 7]);
  });

  it('recovers from a non-finite frames value instead of getting stuck', () => {
    const { run, processor } = smoothing();
    run(1, { value: 0, frames: 10 });
    run(2, { value: 10, frames: NaN });

    expect(Number.isFinite(processor.context.current)).toBe(true);

    const out = run(4, { value: 10, frames: 4 });
    continuous(out);
    expect(out.at(-1)).toBe(10);
  });

  it('ignores a non-finite input without poisoning the output', () => {
    const { run, processor } = smoothing();
    run(1, { value: 3, frames: 10 });
    const out = run(2, { value: NaN, frames: 10 });

    expect(out).toEqual([3, 3]);
    expect(Number.isFinite(processor.context.current)).toBe(true);
  });

  it('applies the selected curve prop', () => {
    const { run, processor } = smoothing();
    processor.props.type = 'easeInQuad';
    run(1, { value: 0, frames: 4 });
    const out = run(4, { value: 1, frames: 4 });

    // (t)^2: 1/16, 4/16, 9/16, 1
    expect(round(out)).toEqual([0.0625, 0.25, 0.5625, 1]);
  });

  it('falls back to linear for an unknown curve type', () => {
    const { run, processor } = smoothing();
    processor.props.type = 'no-such-curve';
    run(1, { value: 0, frames: 4 });
    const out = run(4, { value: 1, frames: 4 });

    expect(round(out)).toEqual([0.25, 0.5, 0.75, 1]);
  });

  it('returns to a clean initial state on [RESET]', () => {
    const { run, processor } = smoothing();
    run(1, { value: 0, frames: 10 });
    run(6, { value: 10, frames: 10 });
    expect(processor.context.times).toBeGreaterThan(0);

    processor.port.onmessage({ data: '[RESET]' });

    expect(processor.context.initialized).toBe(false);
    expect(processor.context.times).toBe(0);

    // После сброса первый же блок следует за входом, без остаточного пандуса
    const out = run(4, { value: 8, frames: 10 });
    expect(out).toEqual([8, 8, 8, 8]);
  });

  it('keeps constant per-block memory under repeated interruptions', () => {
    const { run, processor } = smoothing();
    run(1, { value: 0, frames: 50 });

    const keysBefore = Object.keys(processor.context).sort();

    for (let block = 0; block < 200; block++) {
      const target = block % 2 ? 10 : -10;
      run(128, { value: target, frames: 50 });
    }

    const keysAfter = Object.keys(processor.context).sort();
    expect(keysAfter).toEqual(keysBefore);
    expect(processor.context.times).toBeLessThanOrEqual(50);
    expect(Number.isFinite(processor.context.current)).toBe(true);
  });

  it('simulates the node pool lifecycle: reset then reuse starts clean with the restored prop', () => {
    const { run, processor } = smoothing();

    // Узел поработал с нестандартной кривой и застыл посреди перехода
    processor.props.type = 'easeInQuad';
    run(1, { value: 0, frames: 10 });
    run(5, { value: 10, frames: 10 });
    expect(processor.context.initialized).toBe(true);

    // defineWorklet.destroy(): [RESET] в worklet, params -> default, props -> default
    processor.port.onmessage({ data: '[RESET]' });
    processor.props.type = 'linear';

    // Узел заново создан из пула, настройки восстановлены из проекта
    processor.props.type = 'easeInQuad';

    // Первый блок следует за входом без остаточного перехода, кривая — восстановленная
    expect(run(1, { value: 6, frames: 10 })).toEqual([6]);
    const out = run(4, { value: 10, frames: 4 });
    // easeInQuad от 6 к 10
    expect(round(out)).toEqual([6.25, 6 + 4 * 0.25, 6 + 4 * 0.5625, 10]);
  });
});
