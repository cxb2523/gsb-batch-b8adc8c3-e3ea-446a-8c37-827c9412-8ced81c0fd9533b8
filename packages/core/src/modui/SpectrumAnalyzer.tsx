import React, { useEffect, useRef } from 'react';
import './SpectrumAnalyzer.css';

export interface SpectrumAnalyzerProps {
  dataArray: Uint8Array;
  bufferLength: number;
  width?: number | string;
  height?: number | string;
  barGap?: number;
  backgroundColor?: string;
  colorMode?: 'gradient' | 'solid';
  color?: string;
  className?: string;
  canvasClassName?: string;
}

interface GradientCacheEntry {
  height: number;
  // One gradient per frequency bin; regenerated only when the canvas height
  // changes, never once per animation frame.
  gradients: CanvasGradient[];
}

export const SpectrumAnalyzer: React.FC<SpectrumAnalyzerProps> = ({
  dataArray,
  bufferLength,
  width = '100%',
  height = 150,
  barGap = 2,
  backgroundColor = '#0a0a0a',
  colorMode = 'gradient',
  color = '#00ff88',
  className = '',
  canvasClassName = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Bumped whenever the canvas backing store is resized so the draw effect
  // re-runs instead of leaving the previous frame stretched over the new size.
  const [resizeTick, setResizeTick] = React.useState(0);
  const gradientCacheRef = useRef<GradientCacheEntry | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const nextWidth = Math.max(1, Math.round(rect.width * dpr));
      const nextHeight = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
        canvas.width = nextWidth;
        canvas.height = nextHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        // Geometry changed — cached gradients are stale.
        gradientCacheRef.current = null;
        setResizeTick(tick => tick + 1);
      }
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Also observe layout-driven size changes (e.g. panel resizing) when the
    // browser provides ResizeObserver.
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resizeCanvas);
      observer.observe(canvas);
    }

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const canvasWidth = canvas.width / dpr;
    const canvasHeight = canvas.height / dpr;

    // Always repaint the background first so a disconnected input shows a
    // stable, fully empty panel rather than its last rendered frame.
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    // Guard against an empty / not-yet-ready buffer: without this, the bar
    // geometry below would divide by zero and produce NaN coordinates.
    if (!bufferLength || dataArray.length === 0) {
      return;
    }

    const barWidth = Math.max(1, canvasWidth / bufferLength - barGap);

    // Build (or reuse) the per-frequency gradients. The original component
    // allocated a fresh LinearGradient plus shadow blur for *every* bar on
    // *every* frame — O(bins) gradient objects and expensive shadow passes at
    // 60fps. Caching them by canvas height keeps the same hue-per-frequency
    // look while making steady-state drawing a simple fillRect loop.
    let cache = gradientCacheRef.current;
    if (!cache || cache.height !== canvasHeight || cache.gradients.length !== bufferLength) {
      const gradients: CanvasGradient[] = new Array(bufferLength);
      for (let i = 0; i < bufferLength; i++) {
        const hue = (i / bufferLength) * 120 + 120; // 120 (green) -> 240 (blue)
        const gradient = ctx.createLinearGradient(0, 0, 0, canvasHeight);
        gradient.addColorStop(0, `hsl(${hue}, 100%, 60%)`);
        gradient.addColorStop(1, `hsl(${hue}, 100%, 30%)`);
        gradients[i] = gradient;
      }
      cache = { height: canvasHeight, gradients };
      gradientCacheRef.current = cache;
    }

    ctx.shadowBlur = 0;
    for (let i = 0; i < bufferLength; i++) {
      const barHeight = (dataArray[i] / 255) * canvasHeight;
      const x = i * (barWidth + barGap);
      const y = canvasHeight - barHeight;

      if (colorMode === 'gradient') {
        ctx.fillStyle = cache.gradients[i];
      } else {
        ctx.fillStyle = color;
      }
      ctx.fillRect(x, y, barWidth, barHeight);
    }
  }, [dataArray, bufferLength, barGap, backgroundColor, colorMode, color, resizeTick]);

  const containerClasses = [
    'modui-spectrum-analyzer',
    className,
  ].filter(Boolean).join(' ');

  const canvasClasses = [
    'modui-spectrum-analyzer-canvas',
    canvasClassName,
  ].filter(Boolean).join(' ');

  const containerStyle: React.CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof height === 'number' ? `${height}px` : height,
  };

  return (
    <div className={containerClasses} style={containerStyle}>
      <canvas ref={canvasRef} className={canvasClasses} />
    </div>
  );
};
