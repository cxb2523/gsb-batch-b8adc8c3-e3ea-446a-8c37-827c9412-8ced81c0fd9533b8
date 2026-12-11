import React, { ReactNode } from 'react';
import { useAudioContext } from '../../context/AudioContext';
import { ModStreamRef } from '../../types/ModStream';
import { useAudioAnalyser } from '../../hooks/useAudioAnalyser';

export interface SpectrumAnalyzerRenderProps {
  dataArray: Uint8Array;
  bufferLength: number;
  minDb: number;
  maxDb: number;
  isActive: boolean;
}

export interface SpectrumAnalyzerProps {
  input: ModStreamRef;
  fftSize?: number; // Must be power of 2 between 32 and 32768
  minDecibels?: number;
  maxDecibels?: number;
  smoothingTimeConstant?: number; // 0 to 1, higher = smoother
  children: (props: SpectrumAnalyzerRenderProps) => ReactNode;
}

export const SpectrumAnalyzer: React.FC<SpectrumAnalyzerProps> = ({
  input,
  fftSize = 2048,
  minDecibels = -90,
  maxDecibels = -10,
  smoothingTimeConstant = 0.8,
  children,
}) => {
  const audioContext = useAudioContext();
  const { dataArray, bufferLength, isActive } = useAudioAnalyser(
    audioContext,
    input,
    { fftSize, minDecibels, maxDecibels, smoothingTimeConstant },
    'frequency',
  );

  return <>{children({
    dataArray,
    bufferLength,
    minDb: minDecibels,
    maxDb: maxDecibels,
    isActive,
  })}</>;
};

SpectrumAnalyzer.displayName = 'SpectrumAnalyzer';
