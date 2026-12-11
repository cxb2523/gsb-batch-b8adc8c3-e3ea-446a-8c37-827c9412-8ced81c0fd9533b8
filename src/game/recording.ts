// Compact event-edge recording. Only the moments playerUp flips are stored.
// A single event is [t_ms_since_flight_start, up].
//
// A run spans several flights (one flight per level attempt). Each flight is
// recorded on its own zero-based clock as a separate segment, so a replay can
// restart from its own start independently of any previous flight. A full run
// is therefore an ordered list of segments; an old run stored as one flat
// array is treated as the single segment of its first flight.
export type RecordingEvent = [number, boolean];
export type RecordingSegment = RecordingEvent[];
export type Recording = RecordingSegment[];

// Hard ceiling on the number of edges kept in any one segment. Reaching it
// triggers compaction (coarser time resolution) rather than dropping input,
// so a segment stays bounded no matter how long a flight lasts.
export const MAX_RECORDING_EVENTS = 5000;
// A segment is compacted once it grows past this soft limit, leaving room
// before the hard ceiling.
const COMPACT_AT_EVENTS = 4096;
// First quantisation step used when compaction kicks in; it doubles on each
// pass until the segment fits.
const INITIAL_COMPACTION_BUCKET_MS = 32;

const isEvent = (value: unknown): value is RecordingEvent =>
  Array.isArray(value) &&
  value.length === 2 &&
  typeof value[0] === "number" &&
  Number.isFinite(value[0]) &&
  typeof value[1] === "boolean";

/** A segment with no usable events behaves as an empty tape. */
const sanitizeSegment = (value: unknown): RecordingSegment =>
  Array.isArray(value) ? value.filter(isEvent) : [];

/**
 * Normalise a stored recording into the list-of-segments shape. Accepts the
 * current shape (array of segments) and the legacy shape (one flat segment),
 * discarding anything malformed instead of throwing on replay.
 */
export function normalizeRecording(value: unknown): Recording {
  if (!Array.isArray(value) || value.length === 0) return [];
  // Legacy flat segment: each entry is an event tuple.
  if (isEvent(value[0])) return [sanitizeSegment(value)];
  return value.map(sanitizeSegment).filter((segment) => segment.length > 0);
}

/** Segment recorded for a given flight (0-based flight index). */
export function segmentForFlight(
  recording: Recording,
  flightIndex: number,
): RecordingSegment | null {
  if (!Array.isArray(recording) || recording.length === 0) return null;
  const index = Math.max(0, Math.min(flightIndex, recording.length - 1));
  const segment = recording[index];
  return segment && segment.length > 0 ? segment : null;
}

/**
 * Reduce a segment's resolution until it fits below the soft event limit.
 * Timestamps are quantised onto an increasingly coarse grid; when several
 * edges land on the same grid instant the first one wins, since an input edge
 * holds until the next change. Adjacent edges that then share a value are
 * collapsed, keeping every surviving state transition in order. The final
 * edge is preserved verbatim so a replay keeps its true end time and end
 * state rather than stopping short after compaction.
 */
export function compactSegment(segment: RecordingSegment): RecordingSegment {
  if (segment.length <= COMPACT_AT_EVENTS) return segment;
  const finalEvent = segment[segment.length - 1];
  let bucket = INITIAL_COMPACTION_BUCKET_MS;
  let current = segment;
  while (current.length > COMPACT_AT_EVENTS) {
    const quantized: RecordingSegment = [];
    for (const [t, up] of current) {
      const at = Math.max(0, Math.round(t / bucket) * bucket);
      const last = quantized[quantized.length - 1];
      // First edge at an instant defines the state held from that moment.
      if (!last || last[0] !== at) quantized.push([at, up]);
    }
    const deduped: RecordingSegment = [];
    for (const event of quantized) {
      const last = deduped[deduped.length - 1];
      if (last && last[1] === event[1]) continue;
      deduped.push(event);
    }
    current = deduped;
    bucket *= 2;
  }
  // Preserve the true end of the flight so duration-based replay stops line up.
  const last = current[current.length - 1];
  if (!last || last[0] !== finalEvent[0] || last[1] !== finalEvent[1]) {
    if (last && last[1] === finalEvent[1]) current.pop();
    current.push([...finalEvent]);
  }
  return current;
}

/** Append an event if it represents an actual change from the last recorded value. */
export function appendEvent(
  segment: RecordingSegment,
  t: number,
  up: boolean,
): RecordingSegment {
  if (!Number.isFinite(t)) return segment;
  const last = segment[segment.length - 1];
  if (last && last[1] === up) return segment;
  const next = [...segment, [Math.max(0, Math.round(t)), up] as RecordingEvent];
  return next.length > COMPACT_AT_EVENTS ? compactSegment(next) : next;
}

/** Resolve which `up` value applies at time t. Returns false if before the first event. */
export function valueAt(segment: RecordingSegment, t: number): boolean {
  if (segment.length === 0 || !Number.isFinite(t) || t < 0) return false;
  // Binary search for the largest event with t_event <= t.
  let lo = 0;
  let hi = segment.length - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segment[mid][0] <= t) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result === -1 ? false : segment[result][1];
}

export function recordingDurationMs(segment: RecordingSegment): number {
  if (segment.length === 0) return 0;
  return segment[segment.length - 1][0];
}
