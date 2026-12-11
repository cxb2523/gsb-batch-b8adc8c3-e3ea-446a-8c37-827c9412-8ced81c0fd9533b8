import { GameBoyPlayer } from '../../src-v2/core/GameBoyPlayer';
import { audioBufferToWavBytes } from '../utils/export';
import { unlockAudio } from '../utils/audioUnlock';

/** Bridges the main player controls to the Game Boy synthesis engine. */
export class WarioPlayer {
  private player: GameBoyPlayer | null = null;
  private volume = 0.7;
  private duration = 0;

  async prepare(buffer: ArrayBuffer): Promise<void> {
    const context = await unlockAudio();
    this.player ??= new GameBoyPlayer({}, context);
    this.player.stop();
    const info = this.player.prepareMIDI(buffer);
    if (!info.noteCount || info.duration <= 0) throw new Error('No playable notes found in this MIDI.');
    this.duration = info.duration;
    this.player.setVolume(this.volume);
  }

  /**
   * Start playback from the beginning, or from a 0-1 progress position.
   * Starts directly at the requested offset (a single scheduling pass) so the
   * first audible notes match the reported position.
   */
  async play(progress: number = 0): Promise<void> {
    if (!this.player) return;
    await this.player.resume();
    this.player.playFrom(this.clampProgress(progress) * this.duration);
  }

  /** Pause/resume primitive: restart at an absolute progress position. */
  seek(progress: number): void {
    this.player?.playFrom(this.clampProgress(progress) * this.duration);
  }

  stop(): void { this.player?.stop(); }

  getIsPlaying(): boolean { return this.player?.getIsPlaying() ?? false; }

  setVolume(volume: number): void { this.volume = volume; this.player?.setVolume(volume); }
  getDuration(): number { return this.duration; }
  getCurrentTime(): number { return Math.max(0, Math.min(this.duration, this.player?.getElapsedTime() || 0)); }
  getProgress(): number { return this.duration ? this.getCurrentTime() / this.duration : 0; }
  hasGeneratedContent(): boolean { return this.duration > 0; }

  /**
   * Export a fixed-length clip from the start of the song. Always the opening
   * of the song (never the live playback position), capped at 30 seconds, with
   * the same channel timbre and level as playback.
   */
  async exportMotifWAVBytes(): Promise<Uint8Array> {
    const buffer = await this.player?.renderToBuffer();
    if (!buffer) throw new Error('Nothing to export.');
    return audioBufferToWavBytes(buffer);
  }

  private clampProgress(progress: number): number {
    if (!Number.isFinite(progress)) return 0;
    return Math.max(0, Math.min(1, progress));
  }
}
