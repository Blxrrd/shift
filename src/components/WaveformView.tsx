import { useCallback, useEffect, useRef, useState } from 'react';

interface WaveformViewProps {
  peaks: Float32Array | null;
  duration: number;
  bpm: number;
  isAnalyzing: boolean;
  isPlaying: boolean;
  getPlaybackFraction: () => number;
  seekFraction: number;
  onSeek: (fraction: number) => void;
}

/**
 * Static canvas waveform drawn only on data/resize/theme changes.
 * Playback cursor is a single pure-GPU DOM transform layer (0% canvas redraw per frame).
 */
export function WaveformView({
  peaks,
  duration,
  bpm,
  isAnalyzing,
  isPlaying,
  getPlaybackFraction,
  seekFraction,
  onSeek,
}: WaveformViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const [revealKey, setRevealKey] = useState(0);
  const draggingRef = useRef(false);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = containerRef.current;
    if (!canvas || !wrap) return;

    const rect = wrap.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(80, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const isDark = document.documentElement.classList.contains('dark');
    const barColor = isDark ? '#F3F4F6' : '#111418';
    const gridColor = isDark ? '#2A303A' : '#E2E6EA';
    const mutedColor = isDark ? '#3B4351' : '#CBD2D9';

    // Beat grid lines
    if (duration > 0 && bpm >= 40) {
      const totalBeats = (duration * bpm) / 60;
      if (totalBeats >= 2 && totalBeats <= 256) {
        const step = totalBeats > 64 ? 4 : totalBeats > 32 ? 2 : 1;
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        for (let b = step; b < totalBeats; b += step) {
          const x = Math.round((b / totalBeats) * w) + 0.5;
          ctx.globalAlpha = b % 4 === 0 ? 0.95 : 0.45;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }

    const barCount = Math.min(180, Math.max(48, Math.floor(w / 6)));
    const step = w / barCount;
    const barW = Math.max(2, step * 0.5);
    const drawH = h - 28;
    const midY = h / 2;

    if (!peaks || peaks.length === 0) {
      // Subtle placeholder skeleton bars while decoding
      ctx.fillStyle = mutedColor;
      ctx.globalAlpha = 0.45;
      for (let i = 0; i < barCount; i++) {
        const bh = 8 + Math.abs(Math.sin(i * 0.35)) * 22;
        const x = i * step + (step - barW) / 2;
        ctx.beginPath();
        ctx.roundRect(x, midY - bh / 2, barW, bh, 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    ctx.fillStyle = barColor;
    ctx.globalAlpha = 0.86;
    for (let i = 0; i < barCount; i++) {
      const idx = Math.min(peaks.length - 1, Math.floor((i / barCount) * peaks.length));
      const amp = Math.max(0.05, peaks[idx]);
      const bh = Math.max(3, amp * drawH * 0.92);
      const x = i * step + (step - barW) / 2;
      ctx.beginPath();
      ctx.roundRect(x, midY - bh / 2, barW, bh, 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, [peaks, duration, bpm]);

  // Trigger center-outward reveal whenever new peaks arrive
  useEffect(() => {
    if (peaks && peaks.length > 0) {
      setRevealKey((k) => k + 1);
    }
  }, [peaks]);

  // Redraw on data, size, and dark/light theme class changes
  useEffect(() => {
    draw();
    const wrap = containerRef.current;
    const ro = new ResizeObserver(() => draw());
    if (wrap) ro.observe(wrap);

    const mo = new MutationObserver(() => draw());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [draw]);

  // GPU playhead animation loop (no canvas redraw)
  useEffect(() => {
    let rafId = 0;

    const placePlayhead = (frac: number) => {
      const el = playheadRef.current;
      const wrap = containerRef.current;
      if (!el || !wrap) return;
      const clamped = Math.max(0, Math.min(1, frac));
      const x = clamped * wrap.clientWidth;
      el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      el.style.opacity = clamped > 0.001 || isPlaying ? '1' : '0';
    };

    if (!isPlaying) {
      placePlayhead(seekFraction);
      return;
    }

    const tick = () => {
      placePlayhead(getPlaybackFraction());
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, seekFraction, getPlaybackFraction]);

  const fractionFromPointer = (clientX: number): number => {
    const wrap = containerRef.current;
    if (!wrap) return 0;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Audio waveform seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(seekFraction * duration)}
      onPointerDown={(e) => {
        if (!peaks) return;
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        onSeek(fractionFromPointer(e.clientX));
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current || !peaks) return;
        onSeek(fractionFromPointer(e.clientX));
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      onKeyDown={(e) => {
        if (!peaks) return;
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onSeek(Math.min(1, seekFraction + 0.05));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onSeek(Math.max(0, seekFraction - 0.05));
        }
      }}
      className="relative w-full h-[132px] sm:h-[156px] rounded-xl border border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-paper overflow-hidden select-none cursor-pointer touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-swiss-blue/40"
    >
      <div key={revealKey} className={`w-full h-full ${peaks ? 'wave-reveal' : ''}`}>
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>

      {/* Analysis light sweep */}
      {isAnalyzing && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="wave-scan-bar h-full w-1/3 bg-gradient-to-r from-transparent via-swiss-blue/20 dark:via-swiss-dark-blue/25 to-transparent" />
        </div>
      )}

      {/* GPU-only playhead */}
      <div
        ref={playheadRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 bottom-0 left-0 w-[2px] -ml-[1px] bg-swiss-blue dark:bg-swiss-dark-blue will-change-transform opacity-0"
      >
        <div className="w-2.5 h-2.5 rounded-full bg-swiss-blue dark:bg-swiss-dark-blue -ml-[4px] -mt-[3px]" />
      </div>
    </div>
  );
}
