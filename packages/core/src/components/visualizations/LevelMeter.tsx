import React, { useEffect, useRef, useState, ReactNode } from 'react';
import { useAudioContext } from '../../context/AudioContext';
import { ModStreamRef } from '../../types/ModStream';
import { useAudioAnalyser } from '../../hooks/useAudioAnalyser';

export interface LevelMeterRenderProps {
  level: number; // Current RMS level (0-1)
  peak: number; // Peak level (0-1)
  isClipping: boolean; // True if peak >= 1.0
  isActive: boolean;
}

export interface LevelMeterProps {
  input: ModStreamRef;
  fftSize?: number; // Must be power of 2 between 32 and 32768
  peakHoldTime?: number; // Time in ms to hold peak value
  clipThreshold?: number; // Threshold for clipping indicator (0-1)
  children: (props: LevelMeterRenderProps) => ReactNode;
}

export const LevelMeter: React.FC<LevelMeterProps> = ({
  input,
  fftSize = 2048,
  peakHoldTime = 1000,
  clipThreshold = 0.95,
  children,
}) => {
  const audioContext = useAudioContext();

  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const [isClipping, setIsClipping] = useState(false);

  const peakTimeoutRef = useRef<number | null>(null);
  const peakValueRef = useRef(0); // Track peak without extra re-renders
  // Latest props for use inside the per-frame callback without restarting it.
  const clipThresholdRef = useRef(clipThreshold);
  clipThresholdRef.current = clipThreshold;
  const peakHoldTimeRef = useRef(peakHoldTime);
  peakHoldTimeRef.current = peakHoldTime;

  const clearPeakHold = () => {
    if (peakTimeoutRef.current !== null) {
      window.clearTimeout(peakTimeoutRef.current);
      peakTimeoutRef.current = null;
    }
  };

  const resetMeter = () => {
    clearPeakHold();
    peakValueRef.current = 0;
    setLevel(0);
    setPeak(0);
    setIsClipping(false);
  };

  const { isActive } = useAudioAnalyser(
    audioContext,
    input,
    { fftSize, smoothingTimeConstant: 0.8 },
    'timeDomain',
    // Runs once per frame with fresh time-domain data. The hook reuses the
    // buffer across frames, so deriving metrics here (rather than from a
    // state effect keyed on the buffer) keeps updates flowing every frame.
    (dataArray) => {
      let sum = 0;
      let maxVal = 0;
      for (let i = 0; i < dataArray.length; i++) {
        // Convert from 0-255 to -1 to 1
        const normalized = (dataArray[i] - 128) / 128;
        sum += normalized * normalized;
        maxVal = Math.max(maxVal, Math.abs(normalized));
      }
      const rms = Math.sqrt(sum / dataArray.length);
      setLevel(rms);

      // Update peak if the current level is higher
      if (maxVal > peakValueRef.current) {
        peakValueRef.current = maxVal;
        setPeak(maxVal);
        setIsClipping(maxVal >= clipThresholdRef.current);

        // Reset peak after the configured hold time
        clearPeakHold();
        peakTimeoutRef.current = window.setTimeout(() => {
          setPeak(0);
          setIsClipping(false);
          peakValueRef.current = 0;
          peakTimeoutRef.current = null;
        }, peakHoldTimeRef.current);
      }
    },
  );

  // Reset all meter state whenever the analyser connection drops (input
  // detached or reconnected) so a previous input's peak can never linger.
  useEffect(() => {
    if (!isActive) {
      resetMeter();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive]);

  // Clear any pending peak-hold timer on unmount.
  useEffect(() => () => {
    if (peakTimeoutRef.current !== null) {
      window.clearTimeout(peakTimeoutRef.current);
      peakTimeoutRef.current = null;
    }
  }, []);

  return <>{children({
    level,
    peak,
    isClipping,
    isActive,
  })}</>;
};

LevelMeter.displayName = 'LevelMeter';
