import {
  Check,
  ChevronDown,
  Download,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  buildOutputFilename,
  formatDuration,
  formatKey,
  getCamelot,
  getCompatibleKeys,
  transposeKey,
} from '../engine/musicTheory';
import type { AudioTrackItem, KeyMode, TrackSettings } from '../types/audio';
import { RollingValue } from './RollingValue';
import { WaveformView } from './WaveformView';

interface ActiveStageProps {
  track: AudioTrackItem;
  isMatchSecondary: boolean;
  refName?: string;
  isPlaying: boolean;
  isLooping: boolean;
  metronomeOn: boolean;
  activeBeat: number;
  volume: number;
  playWithRef: boolean;
  matchMix: number;
  seekFraction: number;
  getPlaybackFraction: () => number;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onVolumeChange: (vol: number) => void;
  onTogglePlayWithRef: () => void;
  onMatchMixChange: (mix: number) => void;
  onSeek: (fraction: number) => void;
  onUpdateSettings: (patch: Partial<TrackSettings>) => void;
  onOverrideBpm: (bpm: number) => void;
  onOverrideKey: (root: number, mode: KeyMode) => void;
  onResetTrack: () => void;
  onExportTrack: () => void;
  onDownloadTrack: () => void;
}

export function ActiveStage({
  track,
  isMatchSecondary,
  refName,
  isPlaying,
  isLooping,
  metronomeOn,
  activeBeat,
  volume,
  playWithRef,
  matchMix,
  seekFraction,
  getPlaybackFraction,
  onTogglePlay,
  onToggleLoop,
  onToggleMetronome,
  onVolumeChange,
  onTogglePlayWithRef,
  onMatchMixChange,
  onSeek,
  onUpdateSettings,
  onOverrideBpm,
  onOverrideKey,
  onResetTrack,
  onExportTrack,
  onDownloadTrack,
}: ActiveStageProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [editingBpm, setEditingBpm] = useState(false);
  const [bpmDraft, setBpmDraft] = useState('');
  const [tapRippleKey, setTapRippleKey] = useState(0);
  const [tapCount, setTapCount] = useState(0);
  const tapsRef = useRef<number[]>([]);
  const tapResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tapResetTimerRef.current) window.clearTimeout(tapResetTimerRef.current);
    };
  }, []);

  const isAnalyzing = track.status === 'analyzing';
  const isExporting = track.status === 'exporting';
  const isDone = track.status === 'done' && Boolean(track.outputBlob);

  const detectedBpm = track.detectedBpmOverride ?? track.analysis?.bpm ?? 120;
  const detectedRoot = track.detectedKeyOverride?.root ?? track.analysis?.key.root ?? 0;
  const detectedMode: KeyMode =
    track.detectedKeyOverride?.mode ?? track.analysis?.key.mode ?? 'min';

  const { targetBpm, semitones, cents, formantLock, tapeLink } = track.settings;
  const effSemitones = tapeLink
    ? Math.round(12 * Math.log2(Math.max(0.25, Math.min(4, targetBpm / Math.max(20, detectedBpm)))))
    : semitones;

  const targetKey = transposeKey(detectedRoot, detectedMode, effSemitones);
  const pctDelta = ((targetBpm / Math.max(20, detectedBpm)) - 1) * 100;
  const outputFilename = buildOutputFilename(
    track.name,
    targetBpm,
    targetKey.root,
    targetKey.mode
  );

  const compatibleKeys = getCompatibleKeys(detectedRoot, detectedMode);
  const topKeys = track.analysis?.topKeys ?? [];
  const hasChange =
    Math.abs(targetBpm - detectedBpm) >= 0.05 || semitones !== 0 || cents !== 0 || tapeLink;

  const handleInlineTap = () => {
    const now = performance.now();
    if (tapResetTimerRef.current) window.clearTimeout(tapResetTimerRef.current);
    if (tapsRef.current.length > 0 && now - tapsRef.current[tapsRef.current.length - 1] > 2000) {
      tapsRef.current = [];
    }
    tapsRef.current.push(now);
    if (tapsRef.current.length > 9) tapsRef.current.shift();
    setTapRippleKey((k) => k + 1);
    setTapCount(tapsRef.current.length);

    if (tapsRef.current.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < tapsRef.current.length; i++) {
        intervals.push(tapsRef.current[i] - tapsRef.current[i - 1]);
      }
      intervals.sort((a, b) => a - b);
      const mid = Math.floor(intervals.length / 2);
      const medianMs =
        intervals.length % 2 === 0 ? (intervals[mid - 1] + intervals[mid]) / 2 : intervals[mid];
      const nextBpm = Math.max(40, Math.min(260, Math.round((60000 / medianMs) * 10) / 10));
      onOverrideBpm(nextBpm);
      onUpdateSettings({ targetBpm: nextBpm });
    }

    tapResetTimerRef.current = window.setTimeout(() => {
      tapsRef.current = [];
      setTapCount(0);
    }, 2000);
  };

  const commitBpmEdit = () => {
    setEditingBpm(false);
    const parsed = parseFloat(bpmDraft.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 40 && parsed <= 260) {
      onUpdateSettings({ targetBpm: Math.round(parsed * 10) / 10 });
    }
  };

  return (
    <section className="vt-stage stage-enter bg-swiss-white dark:bg-swiss-dark-surface border border-swiss-line dark:border-swiss-dark-line rounded-xl overflow-hidden">
      {/* Header / Transport Strip */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-swiss-line dark:border-swiss-dark-line bg-swiss-paper/60 dark:bg-swiss-dark-subtle/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-10 h-10 rounded-lg bg-swiss-ink dark:bg-swiss-dark-ink text-swiss-white dark:text-swiss-dark-paper hover:opacity-90 flex items-center justify-center shrink-0 transition-opacity disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4" fill="currentColor" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
            )}
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1
                className="text-sm sm:text-base font-semibold tracking-tight text-swiss-ink dark:text-swiss-dark-ink truncate"
                title={track.name}
              >
                {track.name}
              </h1>
              {isMatchSecondary && (
                <span className="px-2 py-0.5 rounded-full bg-swiss-green-soft dark:bg-swiss-dark-green-soft text-swiss-green dark:text-swiss-dark-green text-[11px] font-semibold shrink-0">
                  Matched to #1
                </span>
              )}
            </div>
            <p className="text-xs text-swiss-dim dark:text-swiss-dark-dim tabular-nums truncate">
              {isAnalyzing
                ? 'Analyzing BPM & key locally…'
                : track.analysis
                ? `${formatDuration(track.analysis.duration)} · ${(track.analysis.sampleRate / 1000).toFixed(1)} kHz · ${track.analysis.channels === 1 ? 'Mono' : 'Stereo'}`
                : track.error ?? 'Ready'}
            </p>
          </div>
        </div>

        {/* Transport utilities: Loop, Click metronome with beat dots, Volume */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={onToggleLoop}
            aria-pressed={isLooping}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
              isLooping
                ? 'border-swiss-ink dark:border-swiss-dark-ink bg-swiss-subtle dark:bg-swiss-dark-line text-swiss-ink dark:text-swiss-dark-ink'
                : 'border-swiss-line dark:border-swiss-dark-line bg-swiss-white dark:bg-swiss-dark-subtle text-swiss-muted dark:text-swiss-dark-muted hover:text-swiss-ink dark:hover:text-swiss-dark-ink'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>Loop</span>
          </button>

          <button
            type="button"
            onClick={onToggleMetronome}
            aria-pressed={metronomeOn}
            title="Metronome click over your audio to verify BPM"
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors ${
              metronomeOn
                ? 'border-swiss-blue dark:border-swiss-dark-blue bg-swiss-blue-soft dark:bg-swiss-dark-blue-soft text-swiss-blue dark:text-swiss-dark-ink'
                : 'border-swiss-line dark:border-swiss-dark-line bg-swiss-white dark:bg-swiss-dark-subtle text-swiss-muted dark:text-swiss-dark-muted hover:text-swiss-ink dark:hover:text-swiss-dark-ink'
            }`}
          >
            <span>Click</span>
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              {[0, 1, 2, 3].map((dot) => {
                const lit = isPlaying && metronomeOn && activeBeat === dot;
                return (
                  <span
                    key={dot}
                    className={`rounded-full transition-all duration-75 ${
                      dot === 0 ? 'w-1.5 h-1.5' : 'w-1.5 h-1.5'
                    } ${
                      lit
                        ? dot === 0
                          ? 'bg-swiss-blue dark:bg-swiss-dark-blue scale-125'
                          : 'bg-swiss-ink dark:bg-swiss-dark-ink scale-115'
                        : 'bg-swiss-line-strong dark:bg-swiss-dark-line-strong opacity-60'
                    }`}
                  />
                );
              })}
            </span>
          </button>

          <label className="hidden md:flex items-center gap-2 pl-1.5">
            <Volume2 className="w-3.5 h-3.5 text-swiss-dim dark:text-swiss-dark-dim" />
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volume * 100)}
              onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
              aria-label="Preview volume"
              className="shift-slider w-20"
            />
          </label>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 sm:p-6 flex flex-col gap-5 sm:gap-6">
        {/* Waveform */}
        <WaveformView
          peaks={track.peaks}
          duration={track.analysis?.duration ?? 0}
          bpm={detectedBpm}
          isAnalyzing={isAnalyzing}
          isPlaying={isPlaying}
          getPlaybackFraction={getPlaybackFraction}
          seekFraction={seekFraction}
          onSeek={onSeek}
        />

        {/* Match #1 audition strip (only when matched to Track #1) */}
        {isMatchSecondary && refName && (
          <div className="rounded-lg border border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-subtle/60 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onTogglePlayWithRef}
                aria-pressed={playWithRef}
                className={`px-3 py-1.5 rounded-md border text-xs font-semibold whitespace-nowrap transition-colors ${
                  playWithRef
                    ? 'border-swiss-ink dark:border-swiss-dark-ink bg-swiss-ink dark:bg-swiss-dark-ink text-swiss-white dark:text-swiss-dark-paper'
                    : 'border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-white dark:bg-swiss-dark-surface text-swiss-ink dark:text-swiss-dark-ink'
                }`}
              >
                {playWithRef ? 'Playing with #1' : 'Play with #1'}
              </button>
              <span className="text-xs text-swiss-muted dark:text-swiss-dark-muted truncate">
                Ref: {refName}
              </span>
            </div>
            {playWithRef && (
              <div className="flex items-center gap-2.5 text-xs shrink-0">
                <span className="text-swiss-dim dark:text-swiss-dark-dim">This</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(matchMix * 100)}
                  onChange={(e) => onMatchMixChange(Number(e.target.value) / 100)}
                  aria-label="Mix between this track and reference #1"
                  className="shift-slider w-28 sm:w-36"
                />
                <span className="text-swiss-dim dark:text-swiss-dark-dim">#1 Ref</span>
              </div>
            )}
          </div>
        )}

        {/* Two BIG spacious control blocks */}
        <div
          className={`grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 ${
            isAnalyzing ? 'opacity-50 pointer-events-none' : ''
          }`}
        >
          {/* LEFT: TEMPO (BPM) */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-swiss-dim dark:text-swiss-dark-dim">
                Tempo
              </span>
              <span className="text-xs tabular-nums text-swiss-muted dark:text-swiss-dark-muted">
                {Math.abs(pctDelta) >= 0.1
                  ? `${pctDelta > 0 ? '+' : ''}${pctDelta.toFixed(1)}% · orig ${detectedBpm}`
                  : `Detected ${detectedBpm} BPM`}
              </span>
            </div>

            <div className="flex items-baseline gap-2.5 min-h-[52px]">
              {editingBpm ? (
                <input
                  type="text"
                  inputMode="decimal"
                  autoFocus
                  value={bpmDraft}
                  onChange={(e) => setBpmDraft(e.target.value.replace(/[^0-9.,]/g, ''))}
                  onBlur={commitBpmEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitBpmEdit();
                    if (e.key === 'Escape') setEditingBpm(false);
                  }}
                  aria-label="Edit target BPM"
                  className="w-36 text-4xl sm:text-5xl font-bold tracking-tight tabular-nums bg-swiss-paper dark:bg-swiss-dark-subtle border border-swiss-ink dark:border-swiss-dark-ink rounded-lg px-2 py-0.5 focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBpmDraft(String(targetBpm));
                    setEditingBpm(true);
                  }}
                  title="Click to type exact BPM"
                  className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-swiss-blue/40 rounded-md"
                >
                  <RollingValue
                    value={targetBpm.toFixed(targetBpm % 1 === 0 ? 0 : 1)}
                    numericValue={targetBpm}
                    className="text-4xl sm:text-5xl font-bold tracking-tight tabular-nums text-swiss-ink dark:text-swiss-dark-ink"
                  />
                </button>
              )}
              <span className="text-sm font-semibold text-swiss-dim dark:text-swiss-dark-dim">
                BPM
              </span>
            </div>

            {/* Big comfortable stepper + slider */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Decrease BPM by 1"
                onClick={() =>
                  onUpdateSettings({ targetBpm: Math.max(40, Math.round((targetBpm - 1) * 10) / 10) })
                }
                className="w-11 h-11 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-swiss-ink dark:text-swiss-dark-ink flex items-center justify-center shrink-0 transition-colors"
              >
                <Minus className="w-4 h-4" />
              </button>

              <input
                type="range"
                min={Math.max(40, Math.floor(detectedBpm * 0.5))}
                max={Math.min(240, Math.ceil(detectedBpm * 1.6))}
                step={0.5}
                value={targetBpm}
                aria-label="Target BPM slider"
                onChange={(e) => onUpdateSettings({ targetBpm: Number(e.target.value) })}
                className="shift-slider flex-1"
              />

              <button
                type="button"
                aria-label="Increase BPM by 1"
                onClick={() =>
                  onUpdateSettings({
                    targetBpm: Math.min(260, Math.round((targetBpm + 1) * 10) / 10),
                  })
                }
                className="w-11 h-11 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-swiss-ink dark:text-swiss-dark-ink flex items-center justify-center shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* 3 clean action buttons */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = Math.max(40, Math.round(detectedBpm * 5) / 10);
                  onOverrideBpm(next);
                  onUpdateSettings({ targetBpm: next });
                }}
                className="px-4 py-2.5 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-xs font-semibold tabular-nums transition-colors"
              >
                ½×
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = Math.min(260, Math.round(detectedBpm * 20) / 10);
                  onOverrideBpm(next);
                  onUpdateSettings({ targetBpm: next });
                }}
                className="px-4 py-2.5 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-xs font-semibold tabular-nums transition-colors"
              >
                2×
              </button>

              <button
                type="button"
                onClick={handleInlineTap}
                className="relative flex-1 overflow-visible px-4 py-2.5 rounded-lg border border-swiss-ink dark:border-swiss-dark-ink bg-swiss-paper dark:bg-swiss-dark-subtle hover:bg-swiss-subtle dark:hover:bg-swiss-dark-line text-xs font-bold tracking-wide transition-colors"
              >
                {tapRippleKey > 0 && (
                  <span
                    key={tapRippleKey}
                    aria-hidden="true"
                    className="tap-ripple pointer-events-none absolute inset-0 rounded-lg border-2 border-swiss-ink dark:border-swiss-dark-ink"
                  />
                )}
                <span className="tabular-nums">
                  {tapCount >= 2 ? `TAP · ${tapCount}` : 'TAP'}
                </span>
              </button>
            </div>
          </div>

          {/* RIGHT: KEY & PITCH */}
          <div className="flex flex-col gap-4 md:border-l md:border-swiss-line md:dark:border-swiss-dark-line md:pl-8 pt-6 md:pt-0 border-t md:border-t-0 border-swiss-line dark:border-swiss-dark-line">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-swiss-dim dark:text-swiss-dark-dim">
                Key &amp; Pitch
              </span>
              <span className="text-xs tabular-nums text-swiss-muted dark:text-swiss-dark-muted">
                {effSemitones !== 0
                  ? `Orig ${formatKey(detectedRoot, detectedMode, true)} (${getCamelot(detectedRoot, detectedMode)})`
                  : track.analysis
                  ? `${track.analysis.key.confidence}% match`
                  : ''}
              </span>
            </div>

            <div className="flex items-center flex-wrap gap-2.5 min-h-[52px]">
              <RollingValue
                value={formatKey(targetKey.root, targetKey.mode)}
                numericValue={effSemitones}
                className="text-4xl sm:text-5xl font-bold tracking-tight text-swiss-ink dark:text-swiss-dark-ink"
              />
              <span className="px-2.5 py-1 rounded-md bg-swiss-subtle dark:bg-swiss-dark-subtle border border-swiss-line dark:border-swiss-dark-line text-xs font-mono font-semibold text-swiss-ink dark:text-swiss-dark-ink">
                {targetKey.camelot}
              </span>
              {effSemitones !== 0 && (
                <span className="px-2.5 py-1 rounded-md bg-swiss-green-soft dark:bg-swiss-dark-green-soft text-swiss-green dark:text-swiss-dark-green text-xs font-semibold tabular-nums">
                  {effSemitones > 0 ? '+' : ''}
                  {effSemitones} st
                </span>
              )}
            </div>

            {/* Big comfortable semitone stepper + slider */}
            <div className={`flex items-center gap-3 ${tapeLink ? 'opacity-45 pointer-events-none' : ''}`}>
              <button
                type="button"
                aria-label="Transpose down 1 semitone"
                onClick={() => onUpdateSettings({ semitones: Math.max(-12, semitones - 1) })}
                className="w-11 h-11 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-swiss-ink dark:text-swiss-dark-ink flex items-center justify-center shrink-0 transition-colors"
              >
                <Minus className="w-4 h-4" />
              </button>

              <input
                type="range"
                min={-12}
                max={12}
                step={1}
                disabled={tapeLink}
                value={semitones}
                aria-label="Pitch shift semitones"
                onChange={(e) => onUpdateSettings({ semitones: Number(e.target.value) })}
                className="shift-slider flex-1"
              />

              <button
                type="button"
                aria-label="Transpose up 1 semitone"
                onClick={() => onUpdateSettings({ semitones: Math.min(12, semitones + 1) })}
                className="w-11 h-11 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-swiss-ink dark:text-swiss-dark-ink flex items-center justify-center shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Clean toggles + quiet More disclosure */}
            <div className="flex items-center justify-between gap-3 flex-wrap pt-0.5">
              <div className="flex items-center gap-4 flex-wrap">
                <label className="flex items-center gap-2 select-none">
                  <input
                    type="checkbox"
                    checked={formantLock}
                    disabled={tapeLink}
                    onChange={(e) => onUpdateSettings({ formantLock: e.target.checked })}
                    className="w-4 h-4 rounded accent-swiss-ink dark:accent-swiss-dark-ink"
                  />
                  <span className="text-xs font-medium text-swiss-ink dark:text-swiss-dark-ink">
                    Formant Lock
                  </span>
                </label>

                <label className="flex items-center gap-2 select-none">
                  <input
                    type="checkbox"
                    checked={tapeLink}
                    onChange={(e) => onUpdateSettings({ tapeLink: e.target.checked })}
                    className="w-4 h-4 rounded accent-swiss-ink dark:accent-swiss-dark-ink"
                  />
                  <span className="text-xs font-medium text-swiss-ink dark:text-swiss-dark-ink">
                    Tape Link
                  </span>
                </label>
              </div>

              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink transition-colors"
              >
                <span>More</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    moreOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Quiet collapsible disclosure: fine cents, detected key candidates, Camelot */}
        <div className="collapsible-grid" data-open={moreOpen}>
          <div className="collapsible-inner">
            <div className="pt-4 border-t border-swiss-line dark:border-swiss-dark-line grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Fine cents */}
              <div className={`space-y-2 ${tapeLink ? 'opacity-45 pointer-events-none' : ''}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-swiss-muted dark:text-swiss-dark-muted">
                    Fine tuning
                  </span>
                  <span className="font-mono tabular-nums text-swiss-ink dark:text-swiss-dark-ink">
                    {cents > 0 ? `+${cents}` : cents} ct
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  disabled={tapeLink}
                  value={cents}
                  onChange={(e) => onUpdateSettings({ cents: Number(e.target.value) })}
                  className="shift-slider w-full"
                />
              </div>

              {/* Top-3 key override */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-swiss-muted dark:text-swiss-dark-muted block">
                  Detected candidates
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {topKeys.map((cand) => {
                    const active =
                      cand.root === detectedRoot && cand.mode === detectedMode;
                    return (
                      <button
                        key={`${cand.root}-${cand.mode}`}
                        type="button"
                        onClick={() => onOverrideKey(cand.root, cand.mode)}
                        className={`px-2.5 py-1 rounded-md border text-xs tabular-nums transition-colors ${
                          active
                            ? 'border-swiss-ink dark:border-swiss-dark-ink bg-swiss-subtle dark:bg-swiss-dark-line font-semibold text-swiss-ink dark:text-swiss-dark-ink'
                            : 'border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-subtle text-swiss-muted dark:text-swiss-dark-muted hover:text-swiss-ink dark:hover:text-swiss-dark-ink'
                        }`}
                      >
                        {formatKey(cand.root, cand.mode, true)} · {cand.confidence}%
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compatible Camelot keys */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-swiss-muted dark:text-swiss-dark-muted block">
                  Compatible keys
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {compatibleKeys.map((ck) => (
                    <span
                      key={ck.camelot}
                      className="px-2.5 py-1 rounded-md border border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-subtle text-xs text-swiss-muted dark:text-swiss-dark-muted tabular-nums"
                    >
                      <span className="font-mono font-semibold text-swiss-ink dark:text-swiss-dark-ink">
                        {ck.camelot}
                      </span>{' '}
                      {formatKey(ck.root, ck.mode, true)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Export Footer Strip */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-swiss-line dark:border-swiss-dark-line bg-swiss-paper/60 dark:bg-swiss-dark-subtle/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <code className="px-2.5 py-1 rounded-md bg-swiss-white dark:bg-swiss-dark-paper border border-swiss-line dark:border-swiss-dark-line text-xs font-mono text-swiss-ink dark:text-swiss-dark-ink truncate">
            {outputFilename}
          </code>
          <span className="text-[11px] font-medium text-swiss-dim dark:text-swiss-dark-dim hidden sm:inline shrink-0">
            ACID BPM tag
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasChange && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onResetTrack}
              className="px-3 py-2 rounded-lg border border-swiss-line dark:border-swiss-dark-line-strong bg-swiss-white dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-xs font-medium text-swiss-muted dark:text-swiss-dark-muted hover:text-swiss-ink dark:hover:text-swiss-dark-ink flex items-center gap-1.5 transition-colors disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}

          {isDone ? (
            <button
              type="button"
              onClick={onDownloadTrack}
              className="px-4 py-2 rounded-lg bg-swiss-ink dark:bg-swiss-dark-ink hover:opacity-90 text-swiss-white dark:text-swiss-dark-paper text-xs font-semibold flex items-center gap-1.5 transition-opacity whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download WAV</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isAnalyzing || isExporting}
              onClick={onExportTrack}
              className="relative overflow-hidden px-4 py-2 rounded-lg bg-swiss-ink dark:bg-swiss-dark-ink hover:opacity-90 text-swiss-white dark:text-swiss-dark-paper text-xs font-semibold flex items-center gap-1.5 transition-opacity whitespace-nowrap disabled:opacity-35"
            >
              {isExporting && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-swiss-white/20 dark:bg-swiss-dark-paper/20 transition-all duration-150"
                  style={{ width: `${Math.max(8, track.progress)}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                {isExporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : track.status === 'done' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{isExporting ? `Exporting ${track.progress}%` : 'Export WAV'}</span>
              </span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
