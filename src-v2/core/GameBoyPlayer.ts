/**
 * Game Boy Player
 *
 * Main entry point for the v2 synthesis engine.
 * Orchestrates MIDI parsing, track analysis, channel mapping,
 * arpeggiator, and APU scheduling.
 *
 * Playback is built on a single primitive, `playFrom(offsetSec)`: scheduling
 * always (re)starts the song at an explicit song-time offset. Pause/resume and
 * seeking are expressed in terms of that primitive, which keeps the audible
 * position, the reported position, and the scheduled notes in lockstep.
 */

import { Midi } from '@tonejs/midi';
import { GameBoyAPU } from '../audio/apu/APU';
import { ChannelMapper } from '../audio/midi/ChannelMapper';
import { Arpeggiator } from '../audio/midi/Arpeggiator';
import { GameBoyArranger, type ArrangerConfig } from '../audio/arranger/GameBoyArranger';
import type { MIDITrack } from '../audio/midi/TrackAnalyzer';
import type {
  ChannelNote,
  ChannelAssignment,
  ChannelId,
  PlaybackInfo,
  ArpNote,
  V2Config
} from '../types';

export interface GameBoyPlayerConfig extends Partial<V2Config> {
  /** Whether to auto-resume audio context on play */
  autoResume: boolean;

  /** Default BPM if not detected from MIDI */
  defaultBPM: number;

  /** Enable the arranger for fuller sound */
  enableArranger: boolean;

  /** Arranger configuration */
  arrangerConfig: Partial<ArrangerConfig>;
}

const DEFAULT_PLAYER_CONFIG: GameBoyPlayerConfig = {
  autoResume: true,
  defaultBPM: 120,
  masterVolume: 0.7,
  enableArranger: false, // OFF by default - too many overlapping notes causes clipping
  arrangerConfig: {},
};

/** Seconds of lead time used when scheduling a note that starts "now". */
const START_LEAD_TIME = 0.1;

/** Default offline render rate for WAV export (chiptune-appropriate). */
const EXPORT_SAMPLE_RATE = 22050;

/** Fixed maximum clip length for WAV export. */
const EXPORT_MAX_SECONDS = 30;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class GameBoyPlayer {
  private apu: GameBoyAPU;
  private mapper: ChannelMapper;
  private arpeggiator: Arpeggiator;
  private arranger: GameBoyArranger;
  private config: GameBoyPlayerConfig;

  private isPlaying: boolean = false;
  private currentPlaybackInfo: PlaybackInfo | null = null;

  /**
   * Audio-context time that corresponds to song time 0 for the current
   * playback run. Song time `t` is scheduled at `playbackStartTime + t`.
   */
  private playbackStartTime: number = 0;

  /** Song position (seconds) reached by the current/last run. */
  private positionSec: number = 0;

  /** Offset the current run was started from (used to keep reports stable). */
  private resumeOffsetSec: number = 0;

  // Progressive scheduling state
  private pendingNotes: ChannelNote[] = [];
  private scheduleIndex: number = 0;
  // Cache of the last arranged song so pause/resume/seek can restart from an
  // offset without re-parsing and (importantly) re-randomising the arrangement.
  private loadedNotes: ChannelNote[] = [];
  private loadedDuration: number = 0;
  private loadedAssignments: ChannelAssignment[] = [];
  private schedulerInterval: ReturnType<typeof setInterval> | null = null;
  private autoStopTimer: ReturnType<typeof setTimeout> | null = null;
  /** Incremented on every start/stop so stale auto-stop timers are ignored. */
  private playbackToken: number = 0;
  private readonly SCHEDULE_AHEAD_TIME = 2.0; // Schedule 2 seconds ahead
  private readonly SCHEDULER_INTERVAL_MS = 250; // Check every 250ms

  constructor(config: Partial<GameBoyPlayerConfig> = {}, audioContext?: AudioContext) {
    this.config = { ...DEFAULT_PLAYER_CONFIG, ...config };
    this.apu = new GameBoyAPU(audioContext, this.config);
    this.mapper = new ChannelMapper();
    this.arpeggiator = new Arpeggiator({ bpm: this.config.defaultBPM });
    this.arranger = new GameBoyArranger(this.config.arrangerConfig);
  }

  /**
   * Get the APU instance for direct channel control.
   */
  getAPU(): GameBoyAPU {
    return this.apu;
  }

  /**
   * Parse and play a MIDI file.
   *
   * @param midiData - MIDI file as ArrayBuffer
   * @returns Playback information
   */
  async playMIDI(midiData: ArrayBuffer, startOffset: number = 0): Promise<PlaybackInfo> {
    // Resume audio context if needed
    if (this.config.autoResume) {
      await this.apu.resume();
    }

    const info = this.prepare(midiData);
    this.startFromOffset(startOffset);
    return info;
  }

  /**
   * Parse, map and arrange a MIDI into GB channel notes and cache the result,
   * WITHOUT starting playback. Lets the WAV export render without a sound.
   */
  prepareMIDI(midiData: ArrayBuffer): PlaybackInfo {
    return this.prepare(midiData);
  }

  private prepare(midiData: ArrayBuffer): PlaybackInfo {
    // Never leave a previous run's sounds or scheduler running when a new
    // song is loaded.
    this.stop();

    const midi = new Midi(midiData);
    const bpm = midi.header.tempos[0]?.bpm || this.config.defaultBPM;
    this.arpeggiator.setBPM(bpm);
    this.arranger.setBPM(bpm);

    const tracks = this.convertMIDITracks(midi);
    const assignments = this.mapper.mapTracks(tracks);
    let gbNotes = this.convertToGBNotes(tracks, assignments);

    if (this.config.enableArranger) {
      const result = this.arranger.arrange(gbNotes, assignments, midi.duration);
      gbNotes = result.notes;
    }

    gbNotes.sort((a, b) => a.startTime - b.startTime);

    // The MIDI header duration can be shorter than the actual notes (or 0 for
    // odd files), so derive the playable length from both.
    const notesEnd = gbNotes.reduce(
      (max, n) => Math.max(max, n.startTime + Math.max(0, n.duration)),
      0
    );
    const duration = Math.max(midi.duration || 0, notesEnd);

    // Cache the arranged song so pause/resume/seek/export reuse the same notes.
    this.loadedNotes = gbNotes;
    this.loadedDuration = duration;
    this.loadedAssignments = assignments;
    this.positionSec = 0;
    this.resumeOffsetSec = 0;
    const info = {
      duration,
      assignments,
      noteCount: gbNotes.length,
    };
    this.currentPlaybackInfo = info;
    return info;
  }

  /**
   * (Re)start playback of the currently loaded song from a time offset in
   * seconds. This is the primitive that pause/resume and seeking are built on.
   */
  playFrom(offsetSec: number): void {
    if (this.loadedNotes.length === 0) return;
    this.startFromOffset(clamp(offsetSec, 0, this.loadedDuration));
  }

  /**
   * Render the currently loaded song to an AudioBuffer offline (faster than
   * real time). Used to export a WAV. Returns null if nothing is loaded.
   *
   * The clip always starts at the beginning of the song and is capped at
   * `maxSeconds`, regardless of where live playback currently is. Channel
   * timbre (duty/preset/mode/volume) is copied from the live APU so the export
   * sounds exactly like playback.
   */
  async renderToBuffer(
    sampleRate: number = EXPORT_SAMPLE_RATE,
    maxSeconds: number = EXPORT_MAX_SECONDS
  ): Promise<AudioBuffer | null> {
    if (this.loadedNotes.length === 0) return null;

    const clipSeconds = Math.min(this.loadedDuration, Math.max(0, maxSeconds));
    if (clipSeconds <= 0) return null;

    const totalDuration = clipSeconds + 0.5; // small release tail
    // No decimation: dropping notes would make the export differ from what is
    // heard during playback. The offline context renders far faster than real
    // time, so every note in the clip is included.
    const notes = this.loadedNotes.filter((n) => n.startTime < clipSeconds);

    const offline = new OfflineAudioContext(
      2,
      Math.ceil(totalDuration * sampleRate),
      sampleRate
    );
    const offlineApu = new GameBoyAPU(offline as unknown as AudioContext, {
      ...this.config,
      // Match the live output level, which the APU owns.
      masterVolume: this.apu.getMasterVolume(),
    });

    this.copyChannelTimbre(offlineApu);

    for (const note of notes) {
      // Channels that are muted in the live mix produce no sound; skip them so
      // the export is identical and does not waste time generating noise.
      if (this.apu.getChannelVolume(note.channel as ChannelId) <= 0) continue;
      offlineApu.scheduleNote(note);
    }

    return offline.startRendering();
  }

  /**
   * Copy the live APU's per-channel timbre settings onto a freshly built APU
   * so an offline render matches what the user hears.
   */
  private copyChannelTimbre(target: GameBoyAPU): void {
    // Start from the arrangement record (authoritative for what was mapped),
    // then overwrite with the live APU state in case anything changed.
    for (const a of this.loadedAssignments) {
      if (a.channelId.startsWith('p') && a.dutyCycle !== undefined) {
        target.setPulseDuty(a.channelId as any, a.dutyCycle);
      } else if (a.channelId.startsWith('w') && a.wavePreset) {
        target.setWavePreset(a.channelId as any, a.wavePreset);
      } else if (a.channelId.startsWith('n') && a.noiseMode) {
        target.setNoiseMode(a.channelId as any, a.noiseMode);
      }
    }

    const pulseIds = ['p1', 'p2', 'p3', 'p4'] as const;
    const waveIds = ['w1', 'w2'] as const;
    const noiseIds = ['n1', 'n2'] as const;

    for (const id of pulseIds) {
      const channel = this.apu.getPulseChannel(id);
      if (channel) target.setPulseDuty(id, channel.getDutyCycle());
    }
    for (const id of waveIds) {
      const channel = this.apu.getWaveChannel(id);
      if (channel) target.setWavePreset(id, channel.getPreset());
    }
    for (const id of noiseIds) {
      const channel = this.apu.getNoiseChannel(id);
      if (channel) target.setNoiseMode(id, channel.getMode());
    }
    for (const id of [...pulseIds, ...waveIds, ...noiseIds] as ChannelId[]) {
      target.setChannelVolume(id, this.apu.getChannelVolume(id));
    }
  }

  private startFromOffset(offsetSec: number): void {
    const offset = clamp(offsetSec, 0, this.loadedDuration);

    this.stopScheduler();
    this.cancelAutoStop();
    this.apu.stopAll();

    // Notes that already finished before the offset are skipped (no repeat),
    // while notes still sounding across the offset are re-entered at the
    // offset with their remaining duration (no skipped tail).
    this.pendingNotes = this.collectNotesFrom(offset);
    this.scheduleIndex = 0;
    this.resumeOffsetSec = offset;
    this.positionSec = offset;

    // Song time `t` is scheduled at `playbackStartTime + t`; the small lead
    // gives the scheduler time to build nodes before they are needed.
    this.playbackStartTime = this.apu.getCurrentTime() + START_LEAD_TIME - offset;
    this.isPlaying = true;

    this.scheduleNextBatch();
    this.startScheduler();
    this.scheduleAutoStop(offset);
  }

  /**
   * Build the subset of notes playable from `offsetSec`.
   *
   * Notes ending at or before the offset are dropped. Notes that began before
   * the offset but are still sounding are kept, retimed to start at the offset
   * with only their remaining duration. This is what makes a resume neither
   * repeat the earlier portion of a held note nor lose its tail.
   */
  private collectNotesFrom(offsetSec: number): ChannelNote[] {
    const epsilon = 1e-6;
    const result: ChannelNote[] = [];

    for (const note of this.loadedNotes) {
      const noteEnd = note.startTime + Math.max(0, note.duration);
      if (noteEnd <= offsetSec + epsilon) continue;

      const start = Math.max(note.startTime, offsetSec);
      const duration = noteEnd - start;
      if (duration <= epsilon) continue;

      result.push(
        start === note.startTime && duration === note.duration
          ? note
          : { ...note, startTime: start, duration }
      );
    }

    return result;
  }

  private scheduleAutoStop(offsetSec: number): void {
    const token = ++this.playbackToken;
    const remaining = Math.max(0, this.loadedDuration - offsetSec);
    // Give the final release tail enough time before halting.
    const delayMs = (remaining + START_LEAD_TIME + 1) * 1000;

    this.autoStopTimer = setTimeout(() => {
      this.autoStopTimer = null;
      if (token !== this.playbackToken || !this.isPlaying) return;
      this.finishPlayback();
    }, delayMs);
  }

  private finishPlayback(): void {
    this.positionSec = this.loadedDuration;
    this.isPlaying = false;
    this.stopScheduler();
    this.pendingNotes = [];
    this.scheduleIndex = 0;
    this.apu.stopAll();
  }

  /**
   * Convert tonejs/midi tracks to our format.
   */
  private convertMIDITracks(midi: InstanceType<typeof Midi>): MIDITrack[] {
    return midi.tracks.map((track) => ({
      channel: track.channel,
      name: track.name,
      notes: track.notes.map(note => ({
        midi: note.midi,
        time: note.time,
        duration: note.duration,
        velocity: Math.round(note.velocity * 127),
      })),
    }));
  }

  /**
   * Convert MIDI notes to GB channel notes using assignments.
   */
  private convertToGBNotes(
    tracks: MIDITrack[],
    assignments: ChannelAssignment[]
  ): ChannelNote[] {
    const gbNotes: ChannelNote[] = [];

    for (const assignment of assignments) {
      const track = tracks[assignment.trackIndex];
      if (!track || track.notes.length === 0) continue;

      // Apply channel-specific settings
      this.applyChannelSettings(assignment);

      // Get notes from track
      let notes: ArpNote[] = track.notes.map(n => ({
        midiNote: n.midi,
        time: n.time,
        duration: n.duration,
        velocity: n.velocity,
      }));

      // Apply arpeggiator if needed
      if (assignment.shouldArpeggiate) {
        notes = this.arpeggiator.arpeggiate(notes);
      }

      // Convert to ChannelNote format
      for (const note of notes) {
        gbNotes.push({
          channel: assignment.channelId,
          midiNote: note.midiNote,
          startTime: note.time,
          duration: note.duration,
          velocity: note.velocity,
        });
      }
    }

    // Sort by start time for efficient scheduling
    return gbNotes.sort((a, b) => a.startTime - b.startTime);
  }

  /**
   * Apply channel-specific settings from assignment.
   */
  private applyChannelSettings(assignment: ChannelAssignment): void {
    const { channelId, dutyCycle, wavePreset, noiseMode } = assignment;

    if (channelId.startsWith('p') && dutyCycle !== undefined) {
      this.apu.setPulseDuty(channelId as any, dutyCycle);
    }

    if (channelId.startsWith('w') && wavePreset) {
      this.apu.setWavePreset(channelId as any, wavePreset);
    }

    if (channelId.startsWith('n') && noiseMode) {
      this.apu.setNoiseMode(channelId as any, noiseMode);
    }
  }

  /**
   * Schedule notes progressively - only schedule notes within the lookahead window.
   */
  private scheduleNextBatch(): void {
    if (!this.isPlaying) return;

    const songNow = this.apu.getCurrentTime() - this.playbackStartTime;
    const scheduleUntil = songNow + this.SCHEDULE_AHEAD_TIME;

    while (this.scheduleIndex < this.pendingNotes.length) {
      const note = this.pendingNotes[this.scheduleIndex];

      // If note is beyond our scheduling window, stop
      if (note.startTime > scheduleUntil) {
        break;
      }

      this.apu.scheduleNote({
        ...note,
        startTime: this.playbackStartTime + note.startTime,
      });

      this.scheduleIndex++;
    }
  }

  /**
   * Start the progressive scheduler.
   */
  private startScheduler(): void {
    this.stopScheduler();

    this.schedulerInterval = setInterval(() => {
      if (!this.isPlaying) {
        this.stopScheduler();
        return;
      }

      this.scheduleNextBatch();

      // Check if all notes have been scheduled
      if (this.scheduleIndex >= this.pendingNotes.length) {
        this.stopScheduler();
      }
    }, this.SCHEDULER_INTERVAL_MS);
  }

  /**
   * Stop the progressive scheduler.
   */
  private stopScheduler(): void {
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
    }
  }

  private cancelAutoStop(): void {
    if (this.autoStopTimer) {
      clearTimeout(this.autoStopTimer);
      this.autoStopTimer = null;
    }
  }

  private outputLatency(): number {
    const ctx = this.apu.getAudioContext() as unknown as {
      outputLatency?: number;
      baseLatency?: number;
    };
    const latency = ctx.outputLatency;
    if (typeof latency === 'number' && Number.isFinite(latency) && latency > 0) {
      return latency;
    }
    return 0;
  }

  /**
   * Stop playback. The reached position is remembered so callers can inspect
   * where playback stopped (pause) without the position collapsing to zero.
   */
  stop(): void {
    const reached = this.getElapsedTime();
    this.positionSec = clamp(reached, 0, this.loadedDuration);
    this.isPlaying = false;
    this.playbackToken++;
    this.stopScheduler();
    this.cancelAutoStop();
    this.pendingNotes = [];
    this.scheduleIndex = 0;
    this.apu.stopAll();
  }

  /**
   * Check if currently playing.
   */
  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  /**
   * Get current playback info.
   */
  getPlaybackInfo(): PlaybackInfo | null {
    return this.currentPlaybackInfo;
  }

  /**
   * Total playable duration of the loaded song in seconds.
   */
  getDuration(): number {
    return this.loadedDuration;
  }

  /**
   * Current song position in seconds. While playing this follows the audio
   * clock (compensating for output latency so it matches what is heard); while
   * paused it holds the position that playback stopped at.
   */
  getElapsedTime(): number {
    if (!this.isPlaying) {
      return clamp(this.positionSec, 0, this.loadedDuration);
    }

    const songNow = this.apu.getCurrentTime() - this.playbackStartTime - this.outputLatency();
    const lowerBound = Math.min(this.resumeOffsetSec, this.loadedDuration);
    return clamp(songNow, lowerBound, this.loadedDuration);
  }

  /**
   * Set master volume.
   */
  setVolume(volume: number): void {
    this.apu.setMasterVolume(volume);
  }

  /**
   * Get master volume.
   */
  getVolume(): number {
    return this.apu.getMasterVolume();
  }

  /**
   * Resume audio context (required after user interaction in most browsers).
   */
  async resume(): Promise<void> {
    await this.apu.resume();
  }

  /**
   * Enable or disable the arranger.
   */
  setArrangerEnabled(enabled: boolean): void {
    this.config.enableArranger = enabled;
    console.log(`Arranger ${enabled ? 'enabled' : 'disabled'}`);
  }

  /**
   * Check if arranger is enabled.
   */
  isArrangerEnabled(): boolean {
    return this.config.enableArranger ?? false;
  }

  /**
   * Get the arranger instance for configuration.
   */
  getArranger(): GameBoyArranger {
    return this.arranger;
  }

  /**
   * Parse MIDI without playing (for analysis/preview).
   */
  analyzeMIDI(midiData: ArrayBuffer): {
    duration: number;
    trackCount: number;
    noteCount: number;
    bpm: number;
    assignments: ChannelAssignment[];
  } {
    const midi = new Midi(midiData);
    const tracks = this.convertMIDITracks(midi);
    const assignments = this.mapper.mapTracks(tracks);

    return {
      duration: midi.duration,
      trackCount: midi.tracks.length,
      noteCount: midi.tracks.reduce((sum, t) => sum + t.notes.length, 0),
      bpm: midi.header.tempos[0]?.bpm || this.config.defaultBPM,
      assignments,
    };
  }

  /**
   * Get detailed track analysis.
   */
  getTrackAnalysis(midiData: ArrayBuffer) {
    const midi = new Midi(midiData);
    const tracks = this.convertMIDITracks(midi);
    return this.mapper.analyzeTracks(tracks);
  }
}
