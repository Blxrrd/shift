import { Check, Copy, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RollingValue } from './RollingValue';

interface TapTempoModalProps {
  open: boolean;
  hasActiveTrack: boolean;
  onClose: () => void;
  onApplyBpm: (bpm: number) => void;
}

export function TapTempoModal({
  open,
  hasActiveTrack,
  onClose,
  onApplyBpm,
}: TapTempoModalProps) {
  const [bpm, setBpm] = useState<number | null>(null);
  const [tapsCount, setTapsCount] = useState(0);
  const [rippleKey, setRippleKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const tapsRef = useRef<number[]>([]);
  const resetTimerRef = useRef<number | null>(null);

  const registerTap = useCallback(() => {
    const now = performance.now();
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    if (tapsRef.current.length > 0 && now - tapsRef.current[tapsRef.current.length - 1] > 2000) {
      tapsRef.current = [];
    }
    tapsRef.current.push(now);
    if (tapsRef.current.length > 9) tapsRef.current.shift();

    setTapsCount(tapsRef.current.length);
    setRippleKey((k) => k + 1);

    if (tapsRef.current.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < tapsRef.current.length; i++) {
        intervals.push(tapsRef.current[i] - tapsRef.current[i - 1]);
      }
      intervals.sort((a, b) => a - b);
      const mid = Math.floor(intervals.length / 2);
      const medianMs =
        intervals.length % 2 === 0 ? (intervals[mid - 1] + intervals[mid]) / 2 : intervals[mid];
      const next = Math.max(40, Math.min(260, Math.round((60000 / medianMs) * 10) / 10));
      setBpm(next);
    }

    resetTimerRef.current = window.setTimeout(() => {
      tapsRef.current = [];
      setTapsCount(0);
    }, 2000);
  }, []);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.key === 'Tab') return;
      e.preventDefault();
      registerTap();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    };
  }, [open, onClose, registerTap]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!bpm) return;
    try {
      await navigator.clipboard.writeText(String(bpm));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-swiss-ink/35 dark:bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tap Tempo"
        onClick={(e) => e.stopPropagation()}
        className="stage-enter w-full max-w-md rounded-xl border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-white dark:bg-swiss-dark-surface p-6 shadow-2xl flex flex-col gap-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-swiss-ink dark:text-swiss-dark-ink">
              Tap Tempo
            </h2>
            <p className="text-xs text-swiss-dim dark:text-swiss-dark-dim">
              Press any key or tap below — resets after 2 s
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tap Tempo"
            className="p-1.5 rounded-lg text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink hover:bg-swiss-subtle dark:hover:bg-swiss-dark-line transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Big tactile pad */}
        <button
          type="button"
          onPointerDown={registerTap}
          className="relative overflow-visible h-44 rounded-xl border border-dashed border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-paper hover:border-swiss-ink dark:hover:border-swiss-dark-ink flex flex-col items-center justify-center gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-swiss-blue/40"
        >
          {rippleKey > 0 && (
            <span
              key={rippleKey}
              aria-hidden="true"
              className="tap-ripple pointer-events-none absolute inset-0 rounded-xl border-2 border-swiss-ink dark:border-swiss-dark-ink"
            />
          )}
          <div className="flex items-baseline gap-2">
            <RollingValue
              value={bpm !== null ? bpm.toFixed(bpm % 1 === 0 ? 0 : 1) : '—'}
              numericValue={bpm ?? 0}
              className="text-6xl font-bold tracking-tight tabular-nums text-swiss-ink dark:text-swiss-dark-ink"
            />
            {bpm !== null && (
              <span className="text-sm font-semibold text-swiss-dim dark:text-swiss-dark-dim">
                BPM
              </span>
            )}
          </div>
          <span className="text-xs font-medium text-swiss-muted dark:text-swiss-dark-muted tabular-nums">
            {tapsCount === 0
              ? 'Tap here or press any key'
              : tapsCount === 1
              ? 'Keep tapping…'
              : `Median of ${tapsCount} taps`}
          </span>
        </button>

        {/* Actions */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!bpm}
              onClick={() => bpm && setBpm(Math.max(40, Math.round(bpm * 5) / 10))}
              className="px-3 py-2 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle text-xs font-semibold tabular-nums disabled:opacity-35"
            >
              ½×
            </button>
            <button
              type="button"
              disabled={!bpm}
              onClick={() => bpm && setBpm(Math.min(260, Math.round(bpm * 20) / 10))}
              className="px-3 py-2 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle text-xs font-semibold tabular-nums disabled:opacity-35"
            >
              2×
            </button>
            <button
              type="button"
              onClick={() => {
                tapsRef.current = [];
                setTapsCount(0);
                setBpm(null);
              }}
              aria-label="Reset taps"
              className="p-2 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!bpm}
              onClick={handleCopy}
              className="px-3 py-2 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle text-xs font-semibold flex items-center gap-1.5 disabled:opacity-35"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            {hasActiveTrack && (
              <button
                type="button"
                disabled={!bpm}
                onClick={() => {
                  if (!bpm) return;
                  onApplyBpm(bpm);
                  onClose();
                }}
                className="px-4 py-2 rounded-lg bg-swiss-ink dark:bg-swiss-dark-ink text-swiss-white dark:text-swiss-dark-paper text-xs font-semibold disabled:opacity-35"
              >
                Apply to Track
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
