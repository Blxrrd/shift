import { ArrowRight, Download, Loader2, Pause, Play, Trash2, X } from 'lucide-react';
import { formatBytes, formatKey, getCamelot, transposeKey } from '../engine/musicTheory';
import type { AudioTrackItem, QueueMode } from '../types/audio';

interface TrackQueueProps {
  items: AudioTrackItem[];
  activeId: string | null;
  playingId: string | null;
  queueMode: QueueMode;
  isBusy: boolean;
  onSelect: (id: string) => void;
  onTogglePlay: (id: string) => void;
  onExportOne: (id: string) => void;
  onDownloadOne: (item: AudioTrackItem) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
}

export function TrackQueue({
  items,
  activeId,
  playingId,
  queueMode,
  isBusy,
  onSelect,
  onTogglePlay,
  onExportOne,
  onDownloadOne,
  onRemove,
  onClearAll,
}: TrackQueueProps) {
  if (items.length < 2) return null;

  return (
    <section className="bg-swiss-white dark:bg-swiss-dark-surface border border-swiss-line dark:border-swiss-dark-line rounded-xl overflow-hidden">
      <div className="px-4 sm:px-6 py-3.5 border-b border-swiss-line dark:border-swiss-dark-line bg-swiss-paper/60 dark:bg-swiss-dark-subtle/60 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-swiss-muted dark:text-swiss-dark-muted">
            Queue
          </h2>
          <span className="text-xs font-medium text-swiss-ink dark:text-swiss-dark-ink bg-swiss-subtle dark:bg-swiss-dark-line px-2 py-0.5 rounded tabular-nums">
            {items.length} files
          </span>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={onClearAll}
          className="text-xs font-medium text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink flex items-center gap-1 transition-colors disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Clear</span>
        </button>
      </div>

      <div className="divide-y divide-swiss-line dark:divide-swiss-dark-line">
        {items.map((item, idx) => {
          const isActive = item.id === activeId;
          const isPlayingThis = item.id === playingId;
          const isRef = queueMode === 'match-first' && idx === 0;
          const isExporting = item.status === 'exporting';
          const isDone = item.status === 'done' && Boolean(item.outputBlob);
          const isAnalyzing = item.status === 'analyzing';

          const origBpm = item.detectedBpmOverride ?? item.analysis?.bpm ?? 120;
          const origRoot = item.detectedKeyOverride?.root ?? item.analysis?.key.root ?? 0;
          const origMode = item.detectedKeyOverride?.mode ?? item.analysis?.key.mode ?? 'min';
          const targetKey = transposeKey(origRoot, origMode, item.settings.semitones);
          const bpmChanged = Math.abs(item.settings.targetBpm - origBpm) >= 0.1;
          const keyChanged = item.settings.semitones !== 0;

          return (
            <div
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors ${
                isActive
                  ? 'bg-swiss-paper/90 dark:bg-swiss-dark-subtle/70'
                  : 'hover:bg-swiss-paper/50 dark:hover:bg-swiss-dark-subtle/35'
              }`}
            >
              {/* Left */}
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePlay(item.id);
                  }}
                  aria-label={isPlayingThis ? `Pause ${item.name}` : `Play ${item.name}`}
                  className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 ${
                    isPlayingThis
                      ? 'bg-swiss-ink dark:bg-swiss-dark-ink text-swiss-white dark:text-swiss-dark-paper border-transparent'
                      : 'bg-swiss-subtle dark:bg-swiss-dark-subtle text-swiss-ink dark:text-swiss-dark-ink border-swiss-line dark:border-swiss-dark-line hover:border-swiss-ink dark:hover:border-swiss-dark-ink'
                  }`}
                >
                  {isPlayingThis ? (
                    <Pause className="w-3.5 h-3.5" fill="currentColor" />
                  ) : (
                    <Play className="w-3.5 h-3.5 ml-0.5" fill="currentColor" />
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-swiss-ink dark:text-swiss-dark-ink truncate">
                      {item.name}
                    </span>
                    {isRef && (
                      <span className="px-2 py-0.5 rounded-full bg-swiss-blue-soft dark:bg-swiss-dark-blue-soft text-swiss-blue dark:text-swiss-dark-ink text-[11px] font-semibold shrink-0">
                        Reference #1
                      </span>
                    )}
                    {!isAnalyzing && item.analysis && (
                      <span className="px-2 py-0.5 rounded-full bg-swiss-subtle dark:bg-swiss-dark-line text-swiss-muted dark:text-swiss-dark-muted text-[11px] font-medium tabular-nums shrink-0 hidden sm:inline">
                        {origBpm} BPM · {formatKey(origRoot, origMode, true)} ({getCamelot(origRoot, origMode)})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-swiss-dim dark:text-swiss-dark-dim tabular-nums truncate mt-0.5">
                    {isAnalyzing
                      ? 'Analyzing…'
                      : `${formatBytes(item.size)} · ${origBpm} BPM · ${formatKey(origRoot, origMode, true)}`}
                  </p>
                </div>
              </div>

              {/* Right: Delta + Export + Remove */}
              <div
                className="flex items-center justify-between sm:justify-end gap-3 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                {!isAnalyzing && (bpmChanged || keyChanged) && (
                  <div className="flex items-center gap-1.5 text-xs tabular-nums">
                    <ArrowRight className="w-3 h-3 text-swiss-dim dark:text-swiss-dark-dim" />
                    <span className="px-2 py-0.5 rounded-md bg-swiss-green-soft dark:bg-swiss-dark-green-soft text-swiss-green dark:text-swiss-dark-green font-semibold">
                      {Math.round(item.settings.targetBpm)} BPM · {formatKey(targetKey.root, targetKey.mode, true)}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  {isDone ? (
                    <button
                      type="button"
                      onClick={() => onDownloadOne(item)}
                      className="px-3 py-1.5 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong hover:border-swiss-ink dark:hover:border-swiss-dark-ink bg-swiss-white dark:bg-swiss-dark-subtle text-xs font-medium text-swiss-ink dark:text-swiss-dark-ink flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                  ) : isExporting ? (
                    <button
                      type="button"
                      disabled
                      className="px-3 py-1.5 rounded-lg border border-swiss-line dark:border-swiss-dark-line bg-swiss-subtle dark:bg-swiss-dark-subtle text-xs font-medium text-swiss-muted dark:text-swiss-dark-muted flex items-center gap-1.5 tabular-nums"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{item.progress}%</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy || isAnalyzing}
                      onClick={() => onExportOne(item.id)}
                      className="px-3 py-1.5 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong hover:border-swiss-ink dark:hover:border-swiss-dark-ink bg-swiss-white dark:bg-swiss-dark-subtle text-xs font-medium text-swiss-ink dark:text-swiss-dark-ink transition-colors disabled:opacity-40"
                    >
                      Export
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => onRemove(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="p-1.5 rounded-lg text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink hover:bg-swiss-subtle dark:hover:bg-swiss-dark-line transition-colors disabled:opacity-35"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
