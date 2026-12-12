import { renderHook, act } from '@testing-library/react';
import { useAudioProcessor, SSTVMode } from '../useAudioProcessor';
import { DecoderState } from '@/lib/sstv/decoder';
import { SSTV_MODES } from '@/lib/sstv/constants';

/**
 * Session-flow tests for the audio processor hook:
 * - switching mode mid-reception restarts decoding from line 1 with the new
 *   mode's dimensions/totals, without tearing down the audio session
 * - stop keeps the decoded image/stats; start begins from a clean state
 * - repeated switching and start/stop cycles don't accumulate audio resources
 */
describe('useAudioProcessor session flow', () => {
  const audioContextMock = () => global.AudioContext as unknown as jest.Mock;
  const getUserMediaMock = () => navigator.mediaDevices.getUserMedia as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('starts recording with stats matching the selected mode', async () => {
    const { result } = renderHook(() => useAudioProcessor('ROBOT36'));

    await act(async () => {
      await result.current.startRecording();
    });

    expect(result.current.state.isRecording).toBe(true);
    expect(result.current.state.stats?.totalLines).toBe(SSTV_MODES.ROBOT36.height);
    expect(result.current.state.stats?.currentLine).toBe(0);
    expect(result.current.state.stats?.state).toBe(DecoderState.DECODING_IMAGE);
    expect(result.current.getDimensions()).toEqual({
      width: SSTV_MODES.ROBOT36.width,
      height: SSTV_MODES.ROBOT36.height,
    });
  });

  test('switching mode mid-session swaps decoder without stopping the audio session', async () => {
    const { result, rerender } = renderHook(
      ({ mode }) => useAudioProcessor(mode),
      { initialProps: { mode: 'ROBOT36' as SSTVMode } }
    );

    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.state.isRecording).toBe(true);

    act(() => {
      rerender({ mode: 'PD120' });
    });

    // Still recording — the audio session was not torn down
    expect(result.current.state.isRecording).toBe(true);
    // Line counter and totals immediately reflect the new mode
    expect(result.current.state.stats?.totalLines).toBe(SSTV_MODES.PD120.height);
    expect(result.current.state.stats?.currentLine).toBe(0);
    expect(result.current.state.stats?.state).toBe(DecoderState.DECODING_IMAGE);
    expect(result.current.getDimensions()).toEqual({
      width: SSTV_MODES.PD120.width,
      height: SSTV_MODES.PD120.height,
    });
    // Exactly one audio session was created — no restart, no accumulation
    expect(audioContextMock()).toHaveBeenCalledTimes(1);
    expect(getUserMediaMock()).toHaveBeenCalledTimes(1);
  });

  test('rapid consecutive mode switches keep a single audio session and end on the last mode', async () => {
    const { result, rerender } = renderHook(
      ({ mode }) => useAudioProcessor(mode),
      { initialProps: { mode: 'ROBOT36' as SSTVMode } }
    );

    await act(async () => {
      await result.current.startRecording();
    });

    for (const mode of ['ROBOT72', 'SCOTTIE_S1', 'PD160', 'PD120'] as SSTVMode[]) {
      act(() => {
        rerender({ mode });
      });
    }

    expect(result.current.state.isRecording).toBe(true);
    expect(result.current.state.stats?.totalLines).toBe(SSTV_MODES.PD120.height);
    expect(result.current.state.stats?.currentLine).toBe(0);
    expect(result.current.getDimensions()).toEqual({
      width: SSTV_MODES.PD120.width,
      height: SSTV_MODES.PD120.height,
    });
    expect(audioContextMock()).toHaveBeenCalledTimes(1);
    expect(getUserMediaMock()).toHaveBeenCalledTimes(1);
  });

  test('switching mode while stopped clears to the new mode without starting', async () => {
    const { result, rerender } = renderHook(
      ({ mode }) => useAudioProcessor(mode),
      { initialProps: { mode: 'ROBOT36' as SSTVMode } }
    );

    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      result.current.stopRecording();
    });
    expect(result.current.state.isRecording).toBe(false);

    act(() => {
      rerender({ mode: 'SCOTTIE_S1' });
    });

    expect(result.current.state.isRecording).toBe(false);
    expect(result.current.state.stats?.totalLines).toBe(SSTV_MODES.SCOTTIE_S1.height);
    expect(result.current.state.stats?.currentLine).toBe(0);
    expect(result.current.state.stats?.state).toBe(DecoderState.IDLE);
    expect(result.current.getDimensions()).toEqual({
      width: SSTV_MODES.SCOTTIE_S1.width,
      height: SSTV_MODES.SCOTTIE_S1.height,
    });
  });

  test('stop keeps stats and image, restart begins from a clean session', async () => {
    const { result } = renderHook(() => useAudioProcessor('ROBOT36'));

    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      result.current.stopRecording();
    });

    // Stats (and thus the decoded image) survive stop so it can be saved
    expect(result.current.state.isRecording).toBe(false);
    expect(result.current.state.stats).not.toBeNull();
    expect(result.current.getImageData()).not.toBeNull();

    await act(async () => {
      await result.current.startRecording();
    });

    // New session starts from line 1 with a fresh decoder
    expect(result.current.state.isRecording).toBe(true);
    expect(result.current.state.stats?.currentLine).toBe(0);
    expect(result.current.state.stats?.totalLines).toBe(SSTV_MODES.ROBOT36.height);
  });

  test('repeated start/stop cycles do not accumulate audio resources', async () => {
    const { result } = renderHook(() => useAudioProcessor('ROBOT36'));

    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await result.current.startRecording();
      });
      act(() => {
        result.current.stopRecording();
      });
    }

    // One AudioContext per session, each one closed on stop
    expect(audioContextMock()).toHaveBeenCalledTimes(3);
    for (const res of audioContextMock().mock.results) {
      expect(res.value.close).toHaveBeenCalled();
    }
    // One media stream per session, every track stopped
    expect(getUserMediaMock()).toHaveBeenCalledTimes(3);
    for (const call of getUserMediaMock().mock.results) {
      const stream = await call.value;
      for (const track of stream.getTracks()) {
        expect(track.stop).toHaveBeenCalled();
      }
    }
  });

  test('concurrent start calls open only one audio session', async () => {
    const { result } = renderHook(() => useAudioProcessor('ROBOT36'));

    let first: Promise<void> | undefined;
    act(() => {
      first = result.current.startRecording();
    });
    // Second call while the first is still awaiting getUserMedia
    await act(async () => {
      await result.current.startRecording();
    });
    await act(async () => {
      await first;
    });

    expect(getUserMediaMock()).toHaveBeenCalledTimes(1);
    expect(audioContextMock()).toHaveBeenCalledTimes(1);
    expect(result.current.state.isRecording).toBe(true);
  });

  test('reset during recording restarts line counting for the current mode', async () => {
    const { result } = renderHook(() => useAudioProcessor('ROBOT72'));

    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      result.current.resetDecoder();
    });

    expect(result.current.state.isRecording).toBe(true);
    expect(result.current.state.stats?.currentLine).toBe(0);
    expect(result.current.state.stats?.totalLines).toBe(SSTV_MODES.ROBOT72.height);
    expect(result.current.state.stats?.state).toBe(DecoderState.DECODING_IMAGE);
  });
});
