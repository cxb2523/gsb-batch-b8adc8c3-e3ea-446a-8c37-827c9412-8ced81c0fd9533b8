import type { AppDispatch } from '../../state/store';
import { setIsAnyTokenMoving } from '../../state/slices/playersSlice';

/**
 * Serialises every token-movement operation (forward move, capture walk-back,
 * unlock) so that a second action can never interleave with an in-flight one.
 *
 * This is also the single owner of the `isAnyTokenMoving` flag: it is raised as
 * soon as something is queued and only lowered once the queue has fully drained.
 * Callers must not toggle that flag themselves, otherwise an overlapping action
 * could clear it while another is still animating and leave a stale flag behind.
 */

let tail: Promise<unknown> = Promise.resolve();
let pending = 0;
// Bumped on reset so tasks from a previous game cannot mutate the new game's
// queue counters or dispatch into its store once they settle late.
let generation = 0;

export function isMoveQueueBusy(): boolean {
  return pending > 0;
}

/**
 * Tears down the queue when a game is left. Without this, a game exited
 * mid-animation would leave `pending > 0` behind, making every subsequent game
 * believe a move is always in flight and skip all saves.
 */
export function resetTokenMovementQueue(): void {
  generation++;
  tail = Promise.resolve();
  pending = 0;
}

export function enqueueTokenMovement<T>(dispatch: AppDispatch, task: () => Promise<T>): Promise<T> {
  const myGeneration = generation;
  pending++;
  dispatch(setIsAnyTokenMoving(true));

  const run = tail.then(async () => {
    try {
      return await task();
    } finally {
      // Ignore tasks that belong to a game that has since been torn down.
      if (myGeneration === generation) {
        pending--;
        if (pending === 0) dispatch(setIsAnyTokenMoving(false));
      }
    }
  });

  // Keep the chain alive regardless of whether this task resolves or rejects.
  tail = run.then(
    () => undefined,
    () => undefined
  );

  return run;
}
