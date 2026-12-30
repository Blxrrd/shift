import { Check, FolderArchive, Loader2, Timer, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { QueueMode, SelectOption, WavBitDepth } from '../types/audio';
import { CustomSelect } from './CustomSelect';

interface ControlBarProps {
  queueMode: QueueMode;
  onQueueModeChange: (mode: QueueMode) => void;
  globalBpm: number;
  onGlobalBpmChange: (bpm: number) => void;
  bitDepth: WavBitDepth;
  onBitDepthChange: (depth: WavBitDepth) => void;
  fileCount: number;
  completedCount: number;
  isExporting: boolean;
  canExport: boolean;
  exportProgress: number;
  exportJustDone: boolean;
  onOpenTap: () => void;
  onExportAll: () => void;
  onDownloadZip: () => void;
}

const QUEUE_MODES: { id: QueueMode; label: string }[] = [
  { id: 'per-file', label: 'Per File' },
  { id: 'sync-all', label: 'Sync All' },
  { id: 'match-first', label: 'Match #1' },
];

const BIT_DEPTH_OPTIONS: SelectOption<string>[] = [
  { value: '16', label: 'WAV 16-bit', hint: 'Smaller' },
  { value: '24', label: 'WAV 24-bit', hint: 'Studio' },
];

export function ControlBar({
  queueMode,
  onQueueModeChange,
  globalBpm,
  onGlobalBpmChange,
  bitDepth,
  onBitDepthChange,
  fileCount,
  completedCount,
  isExporting,
  canExport,
  exportProgress,
  exportJustDone,
  onOpenTap,
  onExportAll,
  onDownloadZip,
}: ControlBarProps) {
  const [bpmInput, setBpmInput] = useState(() => String(globalBpm));

  useEffect(() => {
    const parsed = parseFloat(bpmInput.replace(',', '.'));
    if (parsed !== globalBpm) {
      setBpmInput(String(globalBpm));
    }
  }, [globalBpm]);

  const handleBpmChange = (raw: string) => {
    const sanitized = raw.replace(',', '.').replace(/[^0-9.]/g, '');
    setBpmInput(sanitized);
    const parsed = parseFloat(sanitized);
    if (Number.isFinite(parsed) && parsed >= 40 && parsed <= 260) {
      onGlobalBpmChange(Math.round(parsed * 10) / 10);
    }
  };

  const handleBpmBlur = () => {
    const parsed = parseFloat(bpmInput);
    if (!Number.isFinite(parsed) || parsed < 40 || parsed > 260) {
      setBpmInput(String(globalBpm));
    } else {
      const clamped = Math.round(parsed * 10) / 10;
      setBpmInput(String(clamped));
      onGlobalBpmChange(clamped);
    }
  };

  const modeIndex = Math.max(
    0,
    QUEUE_MODES.findIndex((m) => m.id === queueMode)
  );
  const showMultiControls = fileCount >= 2;

  return (
    <section className="bg-swiss-white dark:bg-swiss-dark-surface border border-swiss-line dark:border-swiss-dark-line rounded-xl p-4 sm:px-5 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 lg:gap-4">
      {/* Left: Queue mode sliding pill + Sync BPM + Bit depth + Tap */}
      <div
        className={`flex flex-wrap items-center gap-2.5 sm:gap-3.5 ${
          isExporting ? 'opacity-55 pointer-events-none' : ''
        }`}
      >
        {showMultiControls && (
          <div
            role="tablist"
            aria-label="Batch mode"
            className="relative grid grid-cols-3 bg-swiss-subtle dark:bg-swiss-dark-subtle p-1 rounded-lg border border-swiss-line dark:border-swiss-dark-line"
          >
            {/* Sliding active pill */}
            <div
              aria-hidden="true"
              className="absolute top-1 bottom-1 left-1 rounded-md bg-swiss-white dark:bg-swiss-dark-surface border border-swiss-line dark:border-swiss-dark-line-strong shadow-xs transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                width: 'calc((100% - 8px) / 3)',
                transform: `translate3d(${modeIndex * 100}%, 0, 0)`,
              }}
            />
            {QUEUE_MODES.map((m) => {
              const active = queueMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onQueueModeChange(m.id)}
                  className={`relative z-10 px-3 py-1.5 rounded-md text-xs whitespace-nowrap transition-colors ${
                    active
                      ? 'font-semibold text-swiss-ink dark:text-swiss-dark-ink'
                      : 'font-medium text-swiss-muted dark:text-swiss-dark-muted hover:text-swiss-ink dark:hover:text-swiss-dark-ink'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        )}

        {showMultiControls && queueMode === 'sync-all' && (
          <div className="flex items-center gap-1.5">
            <div className="relative w-24 shrink-0">
              <input
                type="text"
                inputMode="decimal"
                aria-label="Sync target BPM"
                value={bpmInput}
                onChange={(e) => handleBpmChange(e.target.value)}
                onBlur={handleBpmBlur}
                className="w-full rounded-lg bg-swiss-paper dark:bg-swiss-dark-subtle border border-swiss-line-strong dark:border-swiss-dark-line-strong text-xs font-semibold text-swiss-ink dark:text-swiss-dark-ink px-2.5 py-2 pr-9 tabular-nums focus:outline-none focus:border-swiss-ink dark:focus:border-swiss-dark-ink"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-medium text-swiss-dim dark:text-swiss-dark-dim">
                BPM
              </span>
            </div>
          </div>
        )}

        <CustomSelect
          value={String(bitDepth)}
          options={BIT_DEPTH_OPTIONS}
          onChange={(v) => onBitDepthChange(v === '24' ? 24 : 16)}
          ariaLabel="Export bit depth"
          size="sm"
          minMenuWidth="148px"
        />

        <button
          type="button"
          onClick={onOpenTap}
          className="px-3 py-1.5 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-xs font-medium text-swiss-ink dark:text-swiss-dark-ink flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Timer className="w-3.5 h-3.5 text-swiss-dim dark:text-swiss-dark-dim" />
          <span>Tap BPM</span>
        </button>

        {showMultiControls && queueMode === 'match-first' && (
          <span className="text-xs text-swiss-muted dark:text-swiss-dark-muted hidden xl:inline">
            All tracks snap to Track #1
          </span>
        )}
      </div>

      {/* Right: Batch ZIP + Export All (shown only for 2+ files to avoid duplicating ActiveStage CTA) */}
      {showMultiControls ? (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={completedCount === 0 || isExporting}
            className="w-full sm:w-auto justify-center px-3.5 py-2.5 sm:py-2 rounded-lg bg-swiss-paper dark:bg-swiss-dark-subtle hover:bg-swiss-subtle dark:hover:bg-swiss-dark-line border border-swiss-line-strong dark:border-swiss-dark-line-strong text-xs font-semibold text-swiss-ink dark:text-swiss-dark-ink flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <FolderArchive className="w-3.5 h-3.5 shrink-0" />
            <span>Download ZIP{completedCount > 1 ? ` (${completedCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={onExportAll}
            disabled={!canExport || isExporting}
            className="relative overflow-hidden w-full sm:w-auto justify-center px-4 py-2.5 sm:py-2 rounded-lg bg-swiss-ink dark:bg-swiss-dark-ink hover:opacity-90 text-swiss-white dark:text-swiss-dark-paper text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-opacity disabled:opacity-30 disabled:cursor-not-allowed"
          >
            {isExporting && (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-swiss-white/20 dark:bg-swiss-dark-paper/20 transition-all duration-150"
                style={{ width: `${Math.max(6, exportProgress)}%` }}
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : exportJustDone ? (
                <Check className="w-3.5 h-3.5 shrink-0 text-swiss-dark-green dark:text-swiss-green" />
              ) : (
                <Zap className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isExporting
                  ? `Exporting ${Math.round(exportProgress)}%`
                  : exportJustDone
                  ? 'Exported'
                  : 'Export All'}
              </span>
            </span>
          </button>
        </div>
      ) : (
        <span className="text-xs text-swiss-dim dark:text-swiss-dark-dim hidden sm:inline">
          Space to play · T to tap tempo
        </span>
      )}
    </section>
  );
}
