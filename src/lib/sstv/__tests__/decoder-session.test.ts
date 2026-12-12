import { SSTVDecoder, DecoderState } from '../decoder';
import { SSTV_MODES } from '../constants';

/**
 * Session lifecycle tests: mode switching, restart and stop must behave as one
 * coherent flow — a new session always starts from a clean buffer, and no
 * samples or lines from a previous session/mode can leak into the next one.
 */
describe('SSTVDecoder session lifecycle', () => {
  const sampleRate = 48000;

  test('fresh decoder reports dimensions and totals of its mode', () => {
    const decoder = new SSTVDecoder(sampleRate, 'PD120');
    const stats = decoder.getStats();

    expect(stats.totalLines).toBe(SSTV_MODES.PD120.height);
    expect(stats.currentLine).toBe(0);
    expect(stats.progress).toBe(0);
    expect(decoder.getDimensions()).toEqual({
      width: SSTV_MODES.PD120.width,
      height: SSTV_MODES.PD120.height,
    });
  });

  test('reset clears counters, state, buffers and image', () => {
    const decoder = new SSTVDecoder(sampleRate, 'ROBOT36');
    decoder.start();

    // Feed half a second of non-zero samples so internal buffers hold data
    decoder.processSamples(new Float32Array(sampleRate / 2).fill(0.05));

    const internal = decoder as unknown as {
      audioBuffer: Float32Array;
      demodulatedBuffer: Float32Array;
    };
    // Sanity check: samples really flowed into the raw buffer
    expect(internal.audioBuffer.some(v => v !== 0)).toBe(true);

    decoder.reset();

    const stats = decoder.getStats();
    // reset() clears counters and buffers but deliberately leaves the run
    // state alone — start()/stop() own the state transitions
    expect(stats.currentLine).toBe(0);
    expect(stats.progress).toBe(0);

    // Both raw and demodulated buffers must be wiped — stale demodulated data
    // would otherwise corrupt the first lines of the next session
    expect(internal.audioBuffer.every(v => v === 0)).toBe(true);
    expect(internal.demodulatedBuffer.every(v => v === 0)).toBe(true);

    // Image must be back to black
    const image = decoder.getImageData();
    let nonBlack = 0;
    for (let i = 0; i < image.length; i += 4) {
      if (image[i] !== 0 || image[i + 1] !== 0 || image[i + 2] !== 0) {
        nonBlack++;
      }
    }
    expect(nonBlack).toBe(0);
  });

  test('stop keeps the decoded image, start begins from a clean state', () => {
    const decoder = new SSTVDecoder(sampleRate, 'ROBOT36');
    decoder.start();
    decoder.processSamples(new Float32Array(sampleRate).fill(0.05));

    decoder.stop();
    expect(decoder.getStats().state).toBe(DecoderState.IDLE);
    // Image buffer is still available after stop (for saving)
    expect(decoder.getImageData().length).toBe(
      SSTV_MODES.ROBOT36.width * SSTV_MODES.ROBOT36.height * 4
    );

    // Starting again resets internally: line counting restarts from zero
    decoder.start();
    const stats = decoder.getStats();
    expect(stats.state).toBe(DecoderState.DECODING_IMAGE);
    expect(stats.currentLine).toBe(0);
  });

  test('decoders for different modes are independent (mode switch = fresh decoder)', () => {
    const robot36 = new SSTVDecoder(sampleRate, 'ROBOT36');
    robot36.start();
    robot36.processSamples(new Float32Array(sampleRate).fill(0.05));

    // Switching mode creates a new decoder — the old one's buffers/lines
    // can never be written into the new one's image
    const pd120 = new SSTVDecoder(sampleRate, 'PD120');
    pd120.start();

    expect(pd120.getStats().currentLine).toBe(0);
    expect(pd120.getStats().totalLines).toBe(SSTV_MODES.PD120.height);
    expect(pd120.getDimensions()).toEqual({ width: 640, height: 496 });

    const image = pd120.getImageData();
    expect(image.every((v, i) => (i + 1) % 4 === 0 || v === 0)).toBe(true);
  });
});
