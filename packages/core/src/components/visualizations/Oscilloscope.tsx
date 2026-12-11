import React, { ReactNode } from 'react';
import { useAudioContext } from '../../context/AudioContext';
import { ModStreamRef } from '../../types/ModStream';
import { useAudioAnalyser } from '../../hooks/useAudioAnalyser';

export interface OscilloscopeRenderProps {
  dataArray: Uint8Array;
  bufferLength: number;
  isActive: boolean;
}

export interface OscilloscopeProps {
  input: ModStreamRef;
  fftSize?: number; // Must be power of 2 between 32 and 32768
  children: (props: OscilloscopeRenderProps) => ReactNode;
}

export const Oscilloscope: React.FC<OscilloscopeProps> = ({
  input,
  fftSize = 2048,
  children,
}) => {
  const audioContext = useAudioContext();
  const { dataArray, bufferLength, isActive } = useAudioAnalyser(
    audioContext,
    input,
    { fftSize, smoothingTimeConstant: 0.8 },
    'timeDomain',
  );

  return <>{children({
    dataArray,
    bufferLength,
    isActive,
  })}</>;
};

Oscilloscope.displayName = 'Oscilloscope';
