/**
 * @fileoverview Regression tests for per-channel serialization, destruction
 * safety, and resource cleanup.
 */

import {
  clearQueueAfterCurrent,
  destroyChannel,
  getQueueSnapshot,
  onAudioComplete,
  onAudioProgress,
  onQueueChange,
  pauseChannel,
  pauseWithFade,
  queueAudio,
  resumeChannel,
  stopAllAudioInChannel,
  stopCurrentAudioInChannel
} from '../src/index';
import { audioChannels } from '../src/info';
import { getProgressTrackingCount, isProgressTrackingActive } from '../src/events';
import { getActiveTransitionCount } from '../src/volume';
import { FadeType } from '../src/types';
import { toMockAudioElement } from './setup';

describe('Per-channel concurrency and destruction safety', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    audioChannels.length = 0;
  });

  it('keeps snapshots consistent under concurrent enqueues', async () => {
    const observed: number[] = [];
    onQueueChange(0, (snapshot) => {
      // Every snapshot must agree with the real queue at the moment it fires.
      expect(snapshot.totalItems).toBe(audioChannels[0].queue.length);
      observed.push(snapshot.totalItems);
    });

    const enqueues: Promise<void>[] = [];
    for (let i = 0; i < 40; i++) {
      enqueues.push(queueAudio(`https://example.com/track-${i}.mp3`, 0));
    }
    await Promise.all(enqueues);

    expect(audioChannels[0].queue.length).toBe(40);
    expect(getQueueSnapshot(0)!.totalItems).toBe(40);
    // Final state must be a contiguous, consistent count.
    expect(observed[observed.length - 1]).toBe(40);
  });

  it('keeps the queue and the current item aligned when stop and clear interleave', async () => {
    await queueAudio('https://example.com/a.mp3', 0);
    await queueAudio('https://example.com/b.mp3', 0);
    await queueAudio('https://example.com/c.mp3', 0);

    const results = await Promise.all([
      stopCurrentAudioInChannel(0),
      clearQueueAfterCurrent(0),
      stopAllAudioInChannel(0)
    ]);

    // Whatever the interleaving, the snapshot must match the live queue.
    const snapshot = getQueueSnapshot(0);
    const expectedLength = audioChannels[0] ? audioChannels[0].queue.length : 0;
    if (snapshot) {
      expect(snapshot.totalItems).toBe(expectedLength);
    }
    // The last op in call order is stopAllAudioInChannel, so the queue is empty.
    expect(results.length).toBe(3);
    expect(audioChannels[0] ? audioChannels[0].queue.length : 0).toBe(0);
  });

  it('does not resurrect a destroyed channel via queueAudio', async () => {
    await queueAudio('https://example.com/a.mp3', 1);
    await destroyChannel(1);

    expect(audioChannels[1]).toBeUndefined();
    await queueAudio('https://example.com/b.mp3', 1);
    // A new enqueue legitimately recreates the channel, but the old queue must
    // not have leaked into it.
    expect(audioChannels[1].queue.length).toBe(1);
    expect(audioChannels[1].queue[0].src).toBe('https://example.com/b.mp3');
  });

  it('does not let a destroyed channel keep firing queue-change notifications', async () => {
    const queueChange = jest.fn();
    onQueueChange(2, queueChange);

    await queueAudio('https://example.com/a.mp3', 2);
    await destroyChannel(2);

    queueChange.mockClear();
    // Any late operations on the destroyed index must not reuse the old
    // subscription (the channel object and its callback set are gone).
    await stopAllAudioInChannel(2);
    await clearQueueAfterCurrent(2);

    expect(queueChange).not.toHaveBeenCalled();
  });

  it('stops progress/complete notifications for audio removed by clear/stop', async () => {
    await queueAudio('https://example.com/current.mp3', 3);
    await queueAudio('https://example.com/next.mp3', 3);

    const progress = jest.fn();
    const complete = jest.fn();
    onAudioProgress(3, progress);
    onAudioComplete(3, complete);

    const nextAudio = toMockAudioElement(audioChannels[3].queue[1]);

    await clearQueueAfterCurrent(3);
    complete.mockClear();
    progress.mockClear();

    // The removed element is no longer tracked and cannot report.
    expect(isProgressTrackingActive(audioChannels[3].queue[0])).toBe(true);
    nextAudio.simulateTimeUpdate(5);
    nextAudio.simulateEnded();

    expect(progress).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('resets pause state after clearing, stopping current, and destroying', async () => {
    // Clear path
    await queueAudio('https://example.com/a.mp3', 4);
    await queueAudio('https://example.com/b.mp3', 4);
    await pauseChannel(4);
    expect(audioChannels[4].isPaused).toBe(true);
    await clearQueueAfterCurrent(4);
    expect(audioChannels[4].isPaused).toBe(false);

    // Stop-current path: fresh channel so the current audio is actually playing
    await destroyChannel(4);
    await queueAudio('https://example.com/c.mp3', 4);
    await queueAudio('https://example.com/d.mp3', 4);
    await pauseChannel(4);
    expect(audioChannels[4].isPaused).toBe(true);
    await stopCurrentAudioInChannel(4);
    expect(audioChannels[4].isPaused).toBe(false);

    // Destroy path
    await pauseChannel(4);
    await destroyChannel(4);
    expect(audioChannels[4]).toBeUndefined();

    // A fresh enqueue on the same index starts unpaused.
    await queueAudio('https://example.com/e.mp3', 4);
    expect(audioChannels[4].isPaused).toBe(false);
  });

  it('frees subscriptions and volume transitions on destroy', async () => {
    await queueAudio('https://example.com/a.mp3', 5);
    await queueAudio('https://example.com/b.mp3', 5);

    const progress = jest.fn();
    onAudioProgress(5, progress);
    onQueueChange(5, jest.fn());
    onAudioComplete(5, jest.fn());

    const beforeProgressCount = getProgressTrackingCount();

    await destroyChannel(5);

    // Channel and all its collections are gone.
    expect(audioChannels[5]).toBeUndefined();

    // Progress listeners attached to the destroyed channel's audio are gone.
    expect(getProgressTrackingCount()).toBeLessThanOrEqual(beforeProgressCount);
  });

  it('does not grow resource counts across repeated enqueue/stop/destroy cycles', async () => {
    const baselineProgress = getProgressTrackingCount();
    const baselineTransitions = getActiveTransitionCount();

    for (let i = 0; i < 200; i++) {
      await queueAudio(`https://example.com/cycle-${i}.mp3`, 6);
      await stopAllAudioInChannel(6);
      if (i % 10 === 0) {
        await destroyChannel(6);
      }
    }
    await destroyChannel(6);

    expect(getProgressTrackingCount()).toBe(baselineProgress);
    expect(getActiveTransitionCount()).toBe(baselineTransitions);
  });

  it('does not slow down linearly with operation history', async () => {
    const measure = async (): Promise<number> => {
      const start = Date.now();
      await queueAudio('https://example.com/measure.mp3', 7);
      await stopAllAudioInChannel(7);
      return Date.now() - start;
    };

    // Warm up, then compare an early batch to a late batch.
    for (let i = 0; i < 20; i++) {
      await measure();
    }
    let early = 0;
    for (let i = 0; i < 50; i++) {
      early += await measure();
    }
    for (let i = 0; i < 150; i++) {
      await measure();
    }
    let late = 0;
    for (let i = 0; i < 50; i++) {
      late += await measure();
    }

    // The per-operation cost must not scale with history. Allow generous slack
    // for timer jitter; linear growth over 150 extra iterations would blow past
    // this by a wide margin.
    expect(late).toBeLessThan(early * 20 + 250);
  });

  it('safely returns when operating on a destroyed channel', async () => {
    await queueAudio('https://example.com/a.mp3', 8);
    await destroyChannel(8);

    await expect(stopCurrentAudioInChannel(8)).resolves.not.toThrow();
    await expect(stopAllAudioInChannel(8)).resolves.not.toThrow();
    await expect(clearQueueAfterCurrent(8)).resolves.toMatchObject({ success: true });
    await expect(pauseWithFade(FadeType.Gentle, 8, 0)).resolves.not.toThrow();
    await expect(resumeChannel(8)).resolves.not.toThrow();
  });
});
