/**
 * @fileoverview Per-channel serialization primitives.
 *
 * Operations on a single channel are serialized through an async mutex so that
 * multi-step sequences (check limit -> create element -> enqueue -> notify)
 * cannot interleave with other operations on the same channel. Channels are
 * fully independent, so locking one channel never blocks another.
 *
 * A monotonically increasing "epoch" is kept per channel and bumped whenever a
 * channel is destroyed. Long-running operations capture the epoch before their
 * first await and abort if it changed, which prevents stale continuations from
 * re-activating a destroyed channel or re-attaching old subscriptions.
 */

/**
 * Tail of the pending operation chain for each channel.
 * Entries are removed once a channel drains so the map does not grow without
 * bound across repeated enqueue/stop/destroy cycles.
 */
const channelTails: Map<number, Promise<void>> = new Map();

/**
 * Destruction epoch per channel. Bumped by destroyChannel().
 */
const channelEpochs: Map<number, number> = new Map();

/**
 * Returns the current destruction epoch for a channel.
 * @param channelNumber - Channel to inspect
 * @returns Current epoch (0 for a channel that has never been destroyed)
 * @internal
 */
export const getChannelEpoch = (channelNumber: number): number => {
  return channelEpochs.get(channelNumber) ?? 0;
};

/**
 * Advances the destruction epoch for a channel.
 * Any operation that captured an older epoch will detect the change and abort.
 * @param channelNumber - Channel being destroyed
 * @returns The new epoch
 * @internal
 */
export const bumpChannelEpoch = (channelNumber: number): number => {
  const next: number = (channelEpochs.get(channelNumber) ?? 0) + 1;
  channelEpochs.set(channelNumber, next);
  return next;
};

/**
 * Checks whether an epoch captured earlier is still the current epoch.
 * @param channelNumber - Channel to check
 * @param epoch - Epoch captured at the start of an operation
 * @returns True if the channel has not been destroyed since the epoch was captured
 * @internal
 */
export const isChannelEpochCurrent = (channelNumber: number, epoch: number): boolean => {
  return getChannelEpoch(channelNumber) === epoch;
};

/**
 * Runs an operation exclusively for a given channel.
 *
 * Operations for the same channel are executed one at a time, in call order.
 * The returned promise settles with the operation's own result; failures do not
 * poison the queue for subsequent operations.
 *
 * @param channelNumber - Channel whose critical section is being entered
 * @param operation - Operation to run
 * @returns Promise resolving with the operation result
 * @internal
 */
export const runExclusive = <T>(
  channelNumber: number,
  operation: () => T | Promise<T>
): Promise<T> => {
  const previous: Promise<void> = channelTails.get(channelNumber) ?? Promise.resolve();

  const result: Promise<T> = previous.then(() => operation());

  // The tail must never reject, otherwise one failed operation would block all
  // later operations on the channel.
  const tail: Promise<void> = result.then(
    () => undefined,
    () => undefined
  );

  channelTails.set(channelNumber, tail);

  // Release the bookkeeping once this is the last queued operation.
  void tail.then(() => {
    if (channelTails.get(channelNumber) === tail) {
      channelTails.delete(channelNumber);
    }
  });

  return result;
};

/**
 * Resets all serialization bookkeeping. Intended for tests.
 * @internal
 */
export const resetChannelLocks = (): void => {
  channelTails.clear();
  channelEpochs.clear();
};
