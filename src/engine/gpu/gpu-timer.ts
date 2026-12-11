/**
 * GPU timing: timestamp queries at each pass start/end, resolved to a buffer at frame end,
 * copied to a readback buffer and mapped asynchronously; summed on later frames (does not stall on GPU).
 * Entire timer is a no-op when the adapter lacks `timestamp-query`.
 *
 * Per-frame GPU time uses span: first pass start to last pass end. Per-pass numbers on Apple GPUs (tile-based
 * rendering, adjacent passes overlap on the GPU) are not additive: 2026-11-26 measurement showed ~150 ms sum
 * of passes vs ~10 ms span; even a 1×1 probe pass read 5 ms. Per-pass is only trustworthy on immediate-mode
 * discrete GPUs; we still record them but do not treat sums as ground truth.
 *
 * Precision: Chrome quantizes timestamps to 100 µs by default (side-channel mitigation); individual pass
 * times are coarse. Launch with `--enable-webgpu-developer-features` to disable quantization (scripts/bench.mjs already does).
 */

/** Max passes timed per frame (duplicate names in one frame each get a slot; results summed by name). Excess passes untimed. */
const MAX_PASSES = 64;
/** Readback ring size: GPU typically 1–2 frames behind; when all three slots are busy, skip timing this frame. */
const RING = 3;
/** Stats window: last N frames. */
const WINDOW = 120;

export type GpuTimeStats = {
  /** Number of frames in the window. */
  frames: number;
  /** One-frame GPU time: first pass start to last pass end, ms (includes gaps between submits in the same frame). */
  span: { p50: number; p95: number };
  /** Per-pass name totals per frame, ms, sorted by p50 descending. On tile-based GPUs passes overlap — not additive (see file header). */
  passes: Record<string, { p50: number; p95: number }>;
  /** Whether timestamps are browser-quantized (min delta always a multiple of 100 µs). */
  quantized: boolean;
};

export type GpuTimer = {
  /** Start this frame; call before the first pass. */
  begin(): void;
  /** Spread into pass descriptor: `{ ...timer.pass('world') }`. Empty object when timer off, no slot, or over limit. */
  pass(name: string): { timestampWrites?: GPURenderPassTimestampWrites };
  /** End this frame: call on the last encoder before submit. */
  end(enc: GPUCommandEncoder): void;
  /** Call after submit to start async readback for this frame. */
  afterSubmit(): void;
  stats(): GpuTimeStats | null;
  /** Latest readback span in ms (null if none), for dynamic resolution. */
  latestMs(): number | null;
  dispose(): void;
};

/** Percentile on a sorted ascending array (nearest rank). */
export const percentile = (sorted: readonly number[], p: number): number => {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i]!;
};

const summary = (xs: readonly number[]): { p50: number; p95: number } => {
  const s = [...xs].sort((a, b) => a - b);
  return { p50: +percentile(s, 0.5).toFixed(3), p95: +percentile(s, 0.95).toFixed(3) };
};

/** Raw readback timestamps (ns) for one frame → per-pass totals and span (ms). */
export const frameTimes = (
  stamps: BigUint64Array | readonly bigint[],
  names: readonly string[],
): { span: number; passes: Map<string, number> } => {
  const passes = new Map<string, number>();
  let first: bigint | null = null;
  let last: bigint | null = null;
  for (let i = 0; i < names.length; i += 1) {
    const a = stamps[2 * i]!;
    const b = stamps[2 * i + 1]!;
    // Drivers occasionally return 0 or non-monotonic values (spec-allowed) — skip that pass
    if (a === 0n || b < a) continue;
    const ms = Number(b - a) / 1e6;
    passes.set(names[i]!, (passes.get(names[i]!) ?? 0) + ms);
    if (first === null || a < first) first = a;
    if (last === null || b > last) last = b;
  }
  const span = first !== null && last !== null ? Number(last - first) / 1e6 : 0;
  return { span, passes };
};

type Slot = {
  set: GPUQuerySet;
  resolve: GPUBuffer;
  read: GPUBuffer;
  names: string[];
  busy: boolean;
};

const NOOP: GpuTimer = {
  begin: () => {},
  pass: () => ({}),
  end: () => {},
  afterSubmit: () => {},
  stats: () => null,
  latestMs: () => null,
  dispose: () => {},
};

export const createGpuTimer = (device: GPUDevice): GpuTimer => {
  if (!device.features.has('timestamp-query')) return NOOP;
  const bytes = MAX_PASSES * 2 * 8;
  const slots: Slot[] = Array.from({ length: RING }, () => ({
    set: device.createQuerySet({ type: 'timestamp', count: MAX_PASSES * 2 }),
    resolve: device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    }),
    read: device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    }),
    names: [],
    busy: false,
  }));
  let current: Slot | null = null;
  let pending: Slot | null = null;
  let disposed = false;
  const hist = { span: [] as number[], passes: new Map<string, number[]>() };
  let frames = 0;
  let quantized = true;
  let latest: number | null = null;

  const push = (xs: number[], x: number): void => {
    xs.push(x);
    if (xs.length > WINDOW) xs.shift();
  };

  const harvest = (slot: Slot): void => {
    const n = slot.names.length;
    let t: ReturnType<typeof frameTimes>;
    try {
      // Only the first n passes were mapped — read that range only (full buffer map fails without explicit range)
      const stamps = new BigUint64Array(slot.read.getMappedRange(0, n * 16).slice(0));
      t = frameTimes(stamps, slot.names);
      // Quantization check: any interval not a multiple of 100 µs means unquantized
      if (quantized) {
        for (let i = 0; i < n; i += 1) {
          const d = stamps[2 * i + 1]! - stamps[2 * i]!;
          if (d > 0n && d % 100_000n !== 0n) {
            quantized = false;
            break;
          }
        }
      }
    } finally {
      slot.read.unmap();
      slot.busy = false;
    }
    if (!t.passes.size) return;
    frames += 1;
    latest = t.span;
    push(hist.span, t.span);
    // Record 0 for passes missing this frame so skipped passes do not inflate percentiles
    for (const name of hist.passes.keys()) if (!t.passes.has(name)) t.passes.set(name, 0);
    for (const [name, ms] of t.passes) {
      let xs = hist.passes.get(name);
      if (!xs) hist.passes.set(name, (xs = []));
      push(xs, ms);
    }
  };

  return {
    begin(): void {
      current = slots.find((s) => !s.busy) ?? null;
      if (current) current.names = [];
    },
    pass(name: string): { timestampWrites?: GPURenderPassTimestampWrites } {
      const slot = current;
      if (!slot || slot.names.length >= MAX_PASSES) return {};
      const i = slot.names.length;
      slot.names.push(name);
      return {
        timestampWrites: {
          querySet: slot.set,
          beginningOfPassWriteIndex: 2 * i,
          endOfPassWriteIndex: 2 * i + 1,
        },
      };
    },
    end(enc: GPUCommandEncoder): void {
      const slot = current;
      if (!slot || !slot.names.length) {
        current = null;
        return;
      }
      enc.resolveQuerySet(slot.set, 0, slot.names.length * 2, slot.resolve, 0);
      enc.copyBufferToBuffer(slot.resolve, 0, slot.read, 0, slot.names.length * 16);
      pending = slot;
      current = null;
    },
    afterSubmit(): void {
      const slot = pending;
      pending = null;
      if (!slot) return;
      slot.busy = true;
      slot.read.mapAsync(GPUMapMode.READ, 0, slot.names.length * 16).then(
        () => {
          if (!disposed) harvest(slot);
        },
        () => {
          // Device lost/destroyed rejects map — skip timing this frame
          slot.busy = false;
        },
      );
    },
    stats(): GpuTimeStats | null {
      if (!frames) return null;
      const passes: Record<string, { p50: number; p95: number }> = {};
      [...hist.passes.entries()]
        .map(([name, xs]) => [name, summary(xs)] as const)
        .sort((a, b) => b[1].p50 - a[1].p50)
        .forEach(([name, s]) => (passes[name] = s));
      return {
        frames: hist.span.length,
        span: summary(hist.span),
        passes,
        quantized,
      };
    },
    latestMs: () => latest,
    dispose(): void {
      disposed = true;
      for (const s of slots) {
        s.set.destroy();
        s.resolve.destroy();
        s.read.destroy();
      }
    },
  };
};
