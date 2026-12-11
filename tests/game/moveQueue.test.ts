import { describe, expect, it, beforeEach } from 'vitest';
import {
  enqueueTokenMovement,
  isMoveQueueBusy,
  resetTokenMovementQueue,
} from '../../src/game/movement/moveQueue';
import type { AppDispatch } from '../../src/state/store';

function makeDispatch() {
  const calls: boolean[] = [];
  const dispatch = ((action: unknown) => {
    calls.push((action as { payload: boolean }).payload);
    return action;
  }) as unknown as AppDispatch;
  return { dispatch, calls };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Test movement queue', () => {
  beforeEach(() => {
    resetTokenMovementQueue();
  });

  it('raises the moving flag before running and lowers it only once the queue drains', async () => {
    const { dispatch, calls } = makeDispatch();
    const first = deferred<void>();

    const p1 = enqueueTokenMovement(dispatch, () => first.promise);
    expect(calls).toEqual([true]);
    expect(isMoveQueueBusy()).toBe(true);

    first.resolve();
    await p1;
    await flush();

    expect(calls).toEqual([true, false]);
    expect(isMoveQueueBusy()).toBe(false);
  });

  it('keeps the flag raised while a second queued task is still pending', async () => {
    const { dispatch, calls } = makeDispatch();
    const first = deferred<void>();
    const second = deferred<void>();

    const p1 = enqueueTokenMovement(dispatch, () => first.promise);
    const p2 = enqueueTokenMovement(dispatch, () => second.promise);
    expect(calls).toEqual([true, true]);

    first.resolve();
    await p1;
    await flush();
    // Still busy: the second task has not settled.
    expect(isMoveQueueBusy()).toBe(true);
    expect(calls.at(-1)).toBe(true);

    second.resolve();
    await p2;
    await flush();
    expect(calls.at(-1)).toBe(false);
    expect(isMoveQueueBusy()).toBe(false);
  });

  it('serialises tasks so they never overlap', async () => {
    const { dispatch } = makeDispatch();
    const order: string[] = [];

    const slow = enqueueTokenMovement(dispatch, async () => {
      order.push('slow-start');
      await new Promise((r) => setTimeout(r, 20));
      order.push('slow-end');
    });
    const fast = enqueueTokenMovement(dispatch, () => {
      order.push('fast-start');
      order.push('fast-end');
      return Promise.resolve();
    });

    await Promise.all([slow, fast]);
    expect(order).toEqual(['slow-start', 'slow-end', 'fast-start', 'fast-end']);
  });

  it('recovers the flag and keeps the queue usable when a task rejects', async () => {
    const { dispatch, calls } = makeDispatch();

    await expect(
      enqueueTokenMovement(dispatch, () => Promise.reject(new Error('boom')))
    ).rejects.toThrow('boom');

    await flush();
    expect(isMoveQueueBusy()).toBe(false);
    expect(calls.at(-1)).toBe(false);

    // A following task still runs.
    const after = await enqueueTokenMovement(dispatch, () => Promise.resolve('ok'));
    expect(after).toBe('ok');
    expect(isMoveQueueBusy()).toBe(false);
  });

  it('does not leave the queue stuck after an exit reset', async () => {
    const { dispatch } = makeDispatch();
    const never = deferred<void>();
    void enqueueTokenMovement(dispatch, () => never.promise).catch(() => undefined);
    expect(isMoveQueueBusy()).toBe(true);

    resetTokenMovementQueue();
    expect(isMoveQueueBusy()).toBe(false);

    const result = await enqueueTokenMovement(dispatch, () => Promise.resolve(42));
    expect(result).toBe(42);
  });

  it('ignores a stale task that settles after a reset so the new game is unaffected', async () => {
    const { dispatch, calls } = makeDispatch();
    const stale = deferred<void>();
    const stalePromise = enqueueTokenMovement(dispatch, () => stale.promise);

    resetTokenMovementQueue();
    const fresh = await enqueueTokenMovement(dispatch, () => Promise.resolve('fresh'));
    expect(fresh).toBe('fresh');
    const callsAfterFresh = calls.length;

    // The old task settles late; it must not decrement the new game's counter or
    // dispatch a stray "not moving" flag into it.
    stale.resolve();
    await stalePromise;
    await flush();

    expect(isMoveQueueBusy()).toBe(false);
    expect(calls.length).toBe(callsAfterFresh);
  });
});
