import { Mic, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MicListener, type MicUpdate } from '../engine/micListener';
import { formatKey } from '../engine/musicTheory';

interface MicListenModalProps {
  open: boolean;
  onClose: () => void;
}

export function MicListenModal({ open, onClose }: MicListenModalProps) {
  const listenerRef = useRef<MicListener | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [update, setUpdate] = useState<MicUpdate>({
    level: 0,
    bpm: null,
    bpmConfidence: 0,
    key: null,
    topKeys: [],
    elapsedSec: 0,
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    const listener = new MicListener();
    listenerRef.current = listener;

    listener.start(
      (next) => setUpdate(next),
      (msg) => setError(msg)
    );

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      listener.stop();
      listenerRef.current = null;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-swiss-ink/35 dark:bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mic Listen"
        onClick={(e) => e.stopPropagation()}
        className="stage-enter w-full max-w-md rounded-xl border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-white dark:bg-swiss-dark-surface p-6 shadow-2xl flex flex-col gap-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-swiss-subtle dark:bg-swiss-dark-subtle flex items-center justify-center text-swiss-ink dark:text-swiss-dark-ink">
              <Mic className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-swiss-ink dark:text-swiss-dark-ink">
                Mic Listen
              </h2>
              <p className="text-xs text-swiss-dim dark:text-swiss-dark-dim">
                Stays 100% local in your browser
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Stop listening and close"
            className="p-1.5 rounded-lg text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink hover:bg-swiss-subtle dark:hover:bg-swiss-dark-line transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error ? (
          <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
            {error}
          </div>
        ) : (
          <>
            {/* Live input level meter */}
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-swiss-subtle dark:bg-swiss-dark-subtle overflow-hidden">
                <div
                  className="h-full bg-swiss-ink dark:bg-swiss-dark-ink transition-transform duration-75 origin-left"
                  style={{ transform: `scaleX(${Math.max(0.03, update.level)})` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-swiss-dim dark:text-swiss-dark-dim tabular-nums">
                <span>Listening… play a song or guitar</span>
                <span>{update.elapsedSec.toFixed(0)}s</span>
              </div>
            </div>

            {/* Live readouts */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-paper p-4">
                <div className="text-xs text-swiss-dim dark:text-swiss-dark-dim mb-1">Key</div>
                <div className="text-2xl font-bold tracking-tight text-swiss-ink dark:text-swiss-dark-ink">
                  {update.key ? formatKey(update.key.root, update.key.mode, true) : '—'}
                </div>
                <div className="text-xs font-mono text-swiss-muted dark:text-swiss-dark-muted mt-0.5">
                  {update.key ? `${update.key.camelot} · ${update.key.confidence}%` : 'Waiting…'}
                </div>
              </div>

              <div className="rounded-xl border border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-paper p-4">
                <div className="text-xs text-swiss-dim dark:text-swiss-dark-dim mb-1">BPM</div>
                <div className="text-2xl font-bold tracking-tight tabular-nums text-swiss-ink dark:text-swiss-dark-ink">
                  {update.bpm ?? '—'}
                </div>
                <div className="text-xs text-swiss-muted dark:text-swiss-dark-muted mt-0.5">
                  {update.bpm ? `${update.bpmConfidence}% match` : 'Needs ~3s'}
                </div>
              </div>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-lg bg-swiss-ink dark:bg-swiss-dark-ink text-swiss-white dark:text-swiss-dark-paper text-xs font-semibold hover:opacity-90 transition-opacity"
        >
          Stop Listening
        </button>
      </div>
    </div>
  );
}
