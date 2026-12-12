/**
 * @fileoverview Event handling and emission for the audioq package
 */

import {
  AudioStartInfo,
  AudioCompleteInfo,
  ExtendedAudioQueueChannel,
  QueueSnapshot,
  ProgressCallback,
  AudioInfo,
  GLOBAL_PROGRESS_KEY
} from './types';
import { createQueueSnapshot, getAudioInfoFromElement } from './utils';

/**
 * Emits a queue change event to all registered listeners for a specific channel
 * @param channelNumber - The channel number that experienced a queue change
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * emitQueueChange(0, audioChannels); // Notifies all queue change listeners
 * ```
 */
export const emitQueueChange = (
  channelNumber: number,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel?.queueChangeCallbacks) return;

  const snapshot: QueueSnapshot | null = createQueueSnapshot(channelNumber, audioChannels);
  if (!snapshot) return;

  channel.queueChangeCallbacks.forEach((callback) => {
    try {
      callback(snapshot);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error in queue change callback:', error);
    }
  });
};

/**
 * Emits an audio start event to all registered listeners for a specific channel
 * @param channelNumber - The channel number where audio started
 * @param audioInfo - Information about the audio that started
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * emitAudioStart(0, { src: 'song.mp3', fileName: 'song.mp3', duration: 180000, channelNumber: 0 }, audioChannels);
 * ```
 */
export const emitAudioStart = (
  channelNumber: number,
  audioInfo: AudioStartInfo,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel?.audioStartCallbacks) return;

  channel.audioStartCallbacks.forEach((callback) => {
    try {
      callback(audioInfo);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error in audio start callback:', error);
    }
  });
};

/**
 * Emits an audio complete event to all registered listeners for a specific channel
 * @param channelNumber - The channel number where audio completed
 * @param audioInfo - Information about the audio that completed
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * emitAudioComplete(0, { src: 'song.mp3', fileName: 'song.mp3', channelNumber: 0, remainingInQueue: 2 }, audioChannels);
 * ```
 */
export const emitAudioComplete = (
  channelNumber: number,
  audioInfo: AudioCompleteInfo,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel?.audioCompleteCallbacks) return;

  channel.audioCompleteCallbacks.forEach((callback) => {
    try {
      callback(audioInfo);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error in audio complete callback:', error);
    }
  });
};

/**
 * Emits an audio pause event to all registered listeners for a specific channel
 * @param channelNumber - The channel number where audio was paused
 * @param audioInfo - Information about the audio that was paused
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * emitAudioPause(0, audioInfo, audioChannels);
 * ```
 */
export const emitAudioPause = (
  channelNumber: number,
  audioInfo: AudioInfo,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel?.audioPauseCallbacks) return;

  channel.audioPauseCallbacks.forEach((callback) => {
    try {
      callback(channelNumber, audioInfo);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error in audio pause callback:', error);
    }
  });
};

/**
 * Emits an audio resume event to all registered listeners for a specific channel
 * @param channelNumber - The channel number where audio was resumed
 * @param audioInfo - Information about the audio that was resumed
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * emitAudioResume(0, audioInfo, audioChannels);
 * ```
 */
export const emitAudioResume = (
  channelNumber: number,
  audioInfo: AudioInfo,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel?.audioResumeCallbacks) return;

  channel.audioResumeCallbacks.forEach((callback) => {
    try {
      callback(channelNumber, audioInfo);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error in audio resume callback:', error);
    }
  });
};

// Store listener functions for cleanup
const progressListeners: WeakMap<HTMLAudioElement, () => void> = new WeakMap();

// Mirror of the keys stored in progressListeners, used for leak accounting.
const trackedAudio: Set<HTMLAudioElement> = new Set();

/**
 * Returns the number of audio elements that currently have progress listeners
 * attached. Intended for leak assertions in tests.
 * @internal
 */
export const getProgressTrackingCount = (): number => {
  return trackedAudio.size;
};

/**
 * Checks whether progress tracking is currently active for an audio element.
 * @param audio - Audio element to check
 * @returns True if progress listeners are attached
 * @internal
 */
export const isProgressTrackingActive = (audio: HTMLAudioElement): boolean => {
  return progressListeners.has(audio);
};

/**
 * Removes every progress listener attached to an audio element, regardless of
 * which channel (if any) still references it. Safe to call more than once.
 * @param audio - Audio element to detach listeners from
 * @internal
 */
export const detachProgressTracking = (audio: HTMLAudioElement): void => {
  const updateProgress: (() => void) | undefined = progressListeners.get(audio);
  if (!updateProgress) return;

  audio.removeEventListener('timeupdate', updateProgress);
  audio.removeEventListener('loadedmetadata', updateProgress);
  audio.removeEventListener('play', updateProgress);
  audio.removeEventListener('pause', updateProgress);
  audio.removeEventListener('ended', updateProgress);
  progressListeners.delete(audio);
  trackedAudio.delete(audio);
};

/**
 * Sets up comprehensive progress tracking for an audio element
 * @param audio - The HTML audio element to track
 * @param channelNumber - The channel number this audio belongs to
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * const audioElement = new Audio('song.mp3');
 * setupProgressTracking(audioElement, 0, audioChannels);
 * ```
 */
export const setupProgressTracking = (
  audio: HTMLAudioElement,
  channelNumber: number,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel) return;

  if (!channel.progressCallbacks) {
    channel.progressCallbacks = new Map();
  }

  // Don't set up tracking if already exists
  if (progressListeners.has(audio)) return;

  const updateProgress = (): void => {
    // If the channel has been destroyed, or the audio is no longer part of the
    // queue, stop reporting: removed audio must never drive the UI again.
    const liveChannel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
    if (!liveChannel?.queue.includes(audio)) return;

    // Get callbacks for this specific audio element AND the channel-wide callbacks
    const audioCallbacks: Set<ProgressCallback> =
      liveChannel.progressCallbacks?.get(audio) ?? new Set();
    const channelCallbacks: Set<ProgressCallback> =
      liveChannel.progressCallbacks?.get(GLOBAL_PROGRESS_KEY) ?? new Set();

    // Combine both sets of callbacks
    const allCallbacks: Set<ProgressCallback> = new Set([...audioCallbacks, ...channelCallbacks]);

    if (allCallbacks.size === 0) return;

    const info: AudioInfo | null = getAudioInfoFromElement(audio, channelNumber, audioChannels);
    if (info) {
      allCallbacks.forEach((callback: ProgressCallback) => {
        try {
          callback(info);
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error('Error in progress callback:', error);
        }
      });
    }
  };

  // Store the listener function for cleanup
  progressListeners.set(audio, updateProgress);
  trackedAudio.add(audio);

  // Set up comprehensive event listeners for progress tracking
  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('loadedmetadata', updateProgress);
  audio.addEventListener('play', updateProgress);
  audio.addEventListener('pause', updateProgress);
  audio.addEventListener('ended', updateProgress);
};

/**
 * Cleans up progress tracking for an audio element to prevent memory leaks
 * @param audio - The HTML audio element to clean up
 * @param channelNumber - The channel number this audio belongs to
 * @param audioChannels - Array of audio channels
 * @example
 * ```typescript
 * cleanupProgressTracking(audioElement, 0, audioChannels);
 * ```
 */
export const cleanupProgressTracking = (
  audio: HTMLAudioElement,
  channelNumber: number,
  audioChannels: ExtendedAudioQueueChannel[]
): void => {
  // Detach the DOM listeners first: this must happen even if the channel has
  // already been destroyed, otherwise removed audio keeps emitting progress.
  detachProgressTracking(audio);

  const channel: ExtendedAudioQueueChannel = audioChannels[channelNumber];
  if (!channel?.progressCallbacks) return;

  channel.progressCallbacks.delete(audio);
};
