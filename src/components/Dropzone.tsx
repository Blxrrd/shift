import { AudioLines, Mic, Sparkles, Timer } from 'lucide-react';
import { useRef, useState } from 'react';
import { ACCEPTED_AUDIO_EXTENSIONS } from '../types/audio';

interface DropzoneProps {
  hasFiles: boolean;
  onFilesSelected: (files: FileList | File[]) => void;
  onOpenTap: () => void;
  onOpenMic: () => void;
  onLoadTestLoop: () => void;
  loadingTest?: boolean;
}

export function Dropzone({
  hasFiles,
  onFilesSelected,
  onOpenTap,
  onOpenMic,
  onLoadTestLoop,
  loadingTest = false,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const openPicker = () => {
    inputRef.current?.click();
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
  };

  return (
    <section
      role="button"
      tabIndex={0}
      onClick={openPicker}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPicker();
        }
      }}
      onDragEnter={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={handleDrop}
      className={`vt-dropzone rounded-xl border border-dashed transition-colors px-5 sm:px-8 ${
        hasFiles ? 'py-7' : 'flex-1 min-h-[340px] py-14'
      } flex flex-col items-center justify-center text-center gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-swiss-ink/30 dark:focus-visible:ring-swiss-dark-ink/30 ${
        dragging
          ? 'border-swiss-ink dark:border-swiss-dark-ink bg-swiss-subtle/80 dark:bg-swiss-dark-subtle/70'
          : 'border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-white dark:bg-swiss-dark-surface hover:border-swiss-ink/60 dark:hover:border-swiss-dark-ink/60'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_AUDIO_EXTENSIONS}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <div className="w-12 h-12 rounded-full bg-swiss-subtle dark:bg-swiss-dark-subtle text-swiss-ink dark:text-swiss-dark-ink flex items-center justify-center border border-swiss-line dark:border-swiss-dark-line">
        <AudioLines className="w-5 h-5" strokeWidth={1.8} />
      </div>

      <div className="space-y-1">
        <p className="text-base sm:text-lg font-semibold text-swiss-ink dark:text-swiss-dark-ink tracking-tight">
          {hasFiles ? 'Drop more audio files here' : 'Drop loops, samples, or songs here'}
        </p>
        <p className="text-xs sm:text-sm text-swiss-muted dark:text-swiss-dark-muted">
          Or{' '}
          <span className="text-swiss-ink dark:text-swiss-dark-ink underline underline-offset-2 font-medium">
            browse from your device
          </span>{' '}
          · Drop 2+ files to match keys &amp; BPM
        </p>
      </div>

      {!hasFiles && (
        <>
          <div className="inline-flex items-center gap-2 rounded-lg border border-swiss-line dark:border-swiss-dark-line bg-swiss-paper dark:bg-swiss-dark-paper px-3 py-1.5 text-xs">
            <span className="font-semibold text-swiss-ink dark:text-swiss-dark-ink">Audio</span>
            <span className="text-swiss-dim dark:text-swiss-dark-dim tabular-nums">
              WAV · MP3 · FLAC · OGG · M4A · AIFF
            </span>
          </div>

          <div
            className="flex flex-wrap items-center justify-center gap-2.5 pt-2"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onOpenTap}
              className="px-4 py-2 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-xs font-semibold text-swiss-ink dark:text-swiss-dark-ink flex items-center gap-2 transition-colors"
            >
              <Timer className="w-3.5 h-3.5" />
              <span>Tap BPM</span>
            </button>

            <button
              type="button"
              onClick={onOpenMic}
              className="px-4 py-2 rounded-lg border border-swiss-line-strong dark:border-swiss-dark-line-strong bg-swiss-paper dark:bg-swiss-dark-subtle hover:border-swiss-ink dark:hover:border-swiss-dark-ink text-xs font-semibold text-swiss-ink dark:text-swiss-dark-ink flex items-center gap-2 transition-colors"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Mic Listen</span>
            </button>
          </div>

          <button
            type="button"
            disabled={loadingTest}
            onClick={(e) => {
              e.stopPropagation();
              onLoadTestLoop();
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-swiss-dim dark:text-swiss-dark-dim hover:text-swiss-ink dark:hover:text-swiss-dark-ink underline underline-offset-4 transition-colors disabled:opacity-50"
          >
            <Sparkles className="w-3 h-3" />
            <span>{loadingTest ? 'Generating test loop…' : 'Try test loop (140 BPM · F min)'}</span>
          </button>
        </>
      )}
    </section>
  );
}
