import JSZip from 'jszip';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActiveStage } from './components/ActiveStage';
import { ControlBar } from './components/ControlBar';
import { Dropzone } from './components/Dropzone';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { MicListenModal } from './components/MicListenModal';
import { TapTempoModal } from './components/TapTempoModal';
import type { MascotMood } from './components/ThemeMascot';
import { TrackQueue } from './components/TrackQueue';
import { audioEngine } from './engine/audioEngine';
import {
  buildOutputFilename,
  computeMatchSettings,
  transposeKey,
} from './engine/musicTheory';
import { downsampleToMono, extractWaveformPeaks } from './engine/wavEncoder';
import {
  AUDIO_MIME_PREFIX,
  type AudioTrackItem,
  type KeyCandidate,
  type KeyMode,
  type QueueMode,
  type TrackSettings,
  type WavBitDepth,
} from './types/audio';

const SUPPORTED_EXTS = new Set([
  'wav',
  'mp3',
  'flac',
  'ogg',
  'm4a',
  'aac',
  'opus',
  'aiff',
  'aif',
  'webm',
]);

function makeId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function isAudioFile(file: File): boolean {
  if (file.type && file.type.startsWith(AUDIO_MIME_PREFIX)) return true;
  return SUPPORTED_EXTS.has(getExt(file.name));
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function withLayoutTransition(update: () => void) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  if (typeof docWithVT.startViewTransition === 'function' && !prefersReduced) {
    document.documentElement.classList.add('vt-active');
    const vt = docWithVT.startViewTransition(update);
    vt.finished.finally(() => {
      document.documentElement.classList.remove('vt-active');
    });
  } else {
    update();
  }
}

interface WorkerResponse {
  id: string;
  ok: boolean;
  bpm?: number;
  bpmConfidence?: number;
  key?: KeyCandidate;
  topKeys?: KeyCandidate[];
  error?: string;
}

export default function App() {
  const [items, setItems] = useState<AudioTrackItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [queueMode, setQueueMode] = useState<QueueMode>('per-file');
  const [globalBpm, setGlobalBpm] = useState<number>(140);
  const [bitDepth, setBitDepth] = useState<WavBitDepth>(24);
  const [loadingTest, setLoadingTest] = useState(false);

  const [tapOpen, setTapOpen] = useState(false);
  const [micOpen, setMicOpen] = useState(false);

  // Playback state
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isLooping, setIsLooping] = useState(true);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [activeBeat, setActiveBeat] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [playWithRef, setPlayWithRef] = useState(false);
  const [matchMix, setMatchMix] = useState(0.5);
  const [seekFraction, setSeekFraction] = useState(0);

  // Export & status feedback
  const [isExportingBatch, setIsExportingBatch] = useState(false);
  const [batchProgress, setBatchProgress] = useState(0);
  const [exportJustDone, setExportJustDone] = useState(false);
  const [justFinished, setJustFinished] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Drag & Mascot easter egg triggers (ported from Press)
  const [windowDragging, setWindowDragging] = useState(false);
  const [draggingCookie, setDraggingCookie] = useState(false);
  const [fedTrigger, setFedTrigger] = useState(0);
  const [teasedTrigger, setTeasedTrigger] = useState(0);
  const [snatchedTrigger, setSnatchedTrigger] = useState(0);
  const [walkoutTrigger, setWalkoutTrigger] = useState(0);
  const [baitReturnTrigger, setBaitReturnTrigger] = useState(0);
  const [mascotGone, setMascotGone] = useState(false);

  const itemsRef = useRef<AudioTrackItem[]>(items);
  itemsRef.current = items;
  const activeIdRef = useRef<string | null>(activeId);
  activeIdRef.current = activeId;
  const queueModeRef = useRef<QueueMode>(queueMode);
  queueModeRef.current = queueMode;
  const globalBpmRef = useRef<number>(globalBpm);
  globalBpmRef.current = globalBpm;
  const bitDepthRef = useRef<WavBitDepth>(bitDepth);
  bitDepthRef.current = bitDepth;
  const playingIdRef = useRef<string | null>(playingId);
  playingIdRef.current = playingId;
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;
  const metronomeRef = useRef(metronomeOn);
  metronomeRef.current = metronomeOn;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const playWithRefRef = useRef(playWithRef);
  playWithRefRef.current = playWithRef;
  const matchMixRef = useRef(matchMix);
  matchMixRef.current = matchMix;

  const dragDepthRef = useRef(0);
  const doneTimerRef = useRef<number | null>(null);
  const exportDoneTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingWorkerMetaRef = useRef(
    new Map<string, { duration: number; sampleRate: number; channels: number }>()
  );

  const showNotice = useCallback((msg: string, ms = 4500) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, ms);
  }, []);

  const triggerDoneMood = useCallback(() => {
    setJustFinished(true);
    setExportJustDone(true);
    if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    if (exportDoneTimerRef.current) window.clearTimeout(exportDoneTimerRef.current);
    doneTimerRef.current = window.setTimeout(() => setJustFinished(false), 2400);
    exportDoneTimerRef.current = window.setTimeout(() => setExportJustDone(false), 2200);
  }, []);

  const applyMatchToItems = useCallback((list: AudioTrackItem[], mode: QueueMode, syncBpm: number): AudioTrackItem[] => {
    if (list.length < 2) return list;
    const ref = list[0];
    const refBpm = ref.detectedBpmOverride ?? ref.analysis?.bpm;
    const refRoot = ref.detectedKeyOverride?.root ?? ref.analysis?.key.root;
    const refMode = ref.detectedKeyOverride?.mode ?? ref.analysis?.key.mode;

    return list.map((item, idx) => {
      if (mode === 'per-file' || !item.analysis) return item;
      const srcBpm = item.detectedBpmOverride ?? item.analysis.bpm;
      const srcRoot = item.detectedKeyOverride?.root ?? item.analysis.key.root;
      const srcMode = item.detectedKeyOverride?.mode ?? item.analysis.key.mode;

      if (mode === 'sync-all') {
        if (Math.abs(item.settings.targetBpm - syncBpm) < 0.05) return item;
        return {
          ...item,
          status: item.status === 'done' ? 'ready' : item.status,
          outputBlob: undefined,
          outputName: undefined,
          settings: { ...item.settings, targetBpm: syncBpm },
        };
      }

      // match-first
      if (idx === 0 || !refBpm || refRoot === undefined || !refMode) return item;
      const matched = computeMatchSettings(srcBpm, srcRoot, srcMode, refBpm, refRoot, refMode);
      if (
        Math.abs(item.settings.targetBpm - matched.targetBpm) < 0.05 &&
        item.settings.semitones === matched.semitones
      ) {
        return item;
      }
      return {
        ...item,
        status: item.status === 'done' ? 'ready' : item.status,
        outputBlob: undefined,
        outputName: undefined,
        settings: {
          ...item.settings,
          targetBpm: matched.targetBpm,
          semitones: matched.semitones,
          cents: 0,
          tapeLink: false,
        },
      };
    });
  }, []);

  // Initialize Web Worker for off-main-thread BPM & key detection
  useEffect(() => {
    const worker = new Worker(new URL('./engine/analysisWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const meta = pendingWorkerMetaRef.current.get(msg.id);
      pendingWorkerMetaRef.current.delete(msg.id);

      if (!msg.ok || !msg.key || !msg.topKeys || !meta || typeof msg.bpm !== 'number') {
        setItems((prev) =>
          prev.map((item) =>
            item.id === msg.id
              ? { ...item, status: 'error', error: msg.error ?? 'Audio analysis failed' }
              : item
          )
        );
        return;
      }

      setItems((prev) => {
        const updated = prev.map((item) => {
          if (item.id !== msg.id) return item;
          return {
            ...item,
            status: 'ready' as const,
            analysis: {
              bpm: msg.bpm!,
              bpmConfidence: msg.bpmConfidence ?? 70,
              key: msg.key!,
              topKeys: msg.topKeys!,
              duration: meta.duration,
              sampleRate: meta.sampleRate,
              channels: meta.channels,
            },
            settings: {
              ...item.settings,
              targetBpm: msg.bpm!,
              semitones: 0,
              cents: 0,
            },
          };
        });
        return applyMatchToItems(updated, queueModeRef.current, globalBpmRef.current);
      });

      if (itemsRef.current.length === 1 && itemsRef.current[0]?.id === msg.id) {
        setGlobalBpm(msg.bpm);
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
      audioEngine.stop();
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
      if (exportDoneTimerRef.current) window.clearTimeout(exportDoneTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, [applyMatchToItems]);

  const addFiles = useCallback(
    async (incoming: FileList | File[]) => {
      dragDepthRef.current = 0;
      setWindowDragging(false);

      const list = Array.from(incoming);
      if (list.length === 0) return;

      const accepted: AudioTrackItem[] = [];
      let skipped = 0;

      for (const file of list) {
        if (!isAudioFile(file)) {
          skipped += 1;
          continue;
        }
        accepted.push({
          id: makeId(),
          file,
          name: file.name || `audio_${Date.now()}.wav`,
          size: file.size,
          peaks: null,
          analysis: null,
          detectedBpmOverride: null,
          detectedKeyOverride: null,
          settings: {
            targetBpm: 120,
            semitones: 0,
            cents: 0,
            formantLock: true,
            tapeLink: false,
          },
          status: 'analyzing',
          progress: 0,
        });
      }

      if (skipped > 0) {
        showNotice(`Skipped ${skipped} unsupported ${skipped === 1 ? 'file' : 'files'}.`);
      }
      if (accepted.length === 0) return;

      const wasEmpty = itemsRef.current.length === 0;
      const applyAdd = () => {
        setItems((prev) => [...prev, ...accepted]);
        if (wasEmpty || !activeIdRef.current) {
          setActiveId(accepted[0].id);
        }
      };

      if (wasEmpty) {
        withLayoutTransition(applyAdd);
      } else {
        applyAdd();
      }

      // Decode & dispatch lightweight mono slice to Web Worker (AudioBuffer stays in LRU cache)
      for (const item of accepted) {
        try {
          const decoded = await audioEngine.decodeFile(item.id, item.file);
          const peaks = extractWaveformPeaks(decoded, 180);
          setItems((prev) =>
            prev.map((p) => (p.id === item.id ? { ...p, peaks } : p))
          );

          const mono = downsampleToMono(decoded, 11025, 45);
          pendingWorkerMetaRef.current.set(item.id, {
            duration: decoded.duration,
            sampleRate: decoded.sampleRate,
            channels: decoded.numberOfChannels,
          });
          workerRef.current?.postMessage(
            { id: item.id, samples: mono.samples, sampleRate: mono.sampleRate },
            [mono.samples.buffer]
          );
        } catch {
          setItems((prev) =>
            prev.map((p) =>
              p.id === item.id
                ? {
                    ...p,
                    status: 'error',
                    error: 'Could not decode this audio format in your browser.',
                  }
                : p
            )
          );
        }
      }
    },
    [showNotice]
  );

  // Global window drag-and-drop overlay
  useEffect(() => {
    const resetDrag = () => {
      dragDepthRef.current = 0;
      setWindowDragging(false);
    };
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setWindowDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setWindowDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      resetDrag();
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        addFiles(e.dataTransfer.files);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resetDrag();
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('blur', resetDrag);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('blur', resetDrag);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [addFiles]);

  const startPlaybackForTrack = useCallback(
    async (track: AudioTrackItem, offsetFraction = 0, overrideWithRef?: boolean) => {
      const origBpm = track.detectedBpmOverride ?? track.analysis?.bpm ?? 120;
      const rate = Math.max(0.25, Math.min(4, track.settings.targetBpm / Math.max(20, origBpm)));
      const duration = track.analysis?.duration ?? 0;
      const offsetSec = offsetFraction * duration;

      const list = itemsRef.current;
      const isSecondaryMatch =
        queueModeRef.current === 'match-first' && list.length >= 2 && list[0].id !== track.id;
      const useRef = overrideWithRef ?? (isSecondaryMatch && playWithRefRef.current);

      try {
        await audioEngine.play({
          trackId: track.id,
          file: track.file,
          rate,
          semitones: track.settings.semitones,
          cents: track.settings.cents,
          formantLock: track.settings.formantLock,
          tapeLink: track.settings.tapeLink,
          loop: isLoopingRef.current,
          offsetSec,
          volume: volumeRef.current,
          metronome: metronomeRef.current,
          targetBpm: track.settings.targetBpm,
          matchRef:
            useRef && list[0]
              ? {
                  trackId: list[0].id,
                  file: list[0].file,
                  mix: matchMixRef.current,
                }
              : undefined,
          onBeat: (b) => setActiveBeat(b),
          onEnded: () => {
            setPlayingId(null);
            setSeekFraction(0);
          },
        });
        setPlayingId(track.id);
      } catch (err) {
        setPlayingId(null);
        showNotice(err instanceof Error ? err.message : 'Playback failed.');
      }
    },
    [showNotice]
  );

  const handleTogglePlay = useCallback(
    (id?: string) => {
      const targetId = id ?? activeIdRef.current;
      if (!targetId) return;
      if (playingIdRef.current === targetId) {
        setSeekFraction(audioEngine.getPlaybackFraction());
        audioEngine.stop();
        setPlayingId(null);
        return;
      }
      const track = itemsRef.current.find((t) => t.id === targetId);
      if (!track || track.status === 'analyzing') return;
      if (activeIdRef.current !== targetId) {
        setActiveId(targetId);
        setSeekFraction(0);
      }
      startPlaybackForTrack(track, activeIdRef.current === targetId ? seekFraction : 0);
    },
    [seekFraction, startPlaybackForTrack]
  );

  // Keyboard shortcuts: Space play/pause, T open Tap Tempo modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (tapOpen || micOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && activeIdRef.current) {
        e.preventDefault();
        handleTogglePlay();
      } else if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setTapOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tapOpen, micOpen, handleTogglePlay]);

  const handleUpdateSettings = useCallback(
    (trackId: string, patch: Partial<TrackSettings>) => {
      let nextTrack: AudioTrackItem | null = null;
      setItems((prev) => {
        const mapped = prev.map((item) => {
          if (item.id !== trackId) return item;
          const nextSettings = { ...item.settings, ...patch };
          const updated: AudioTrackItem = {
            ...item,
            settings: nextSettings,
            status: item.status === 'done' ? 'ready' : item.status,
            outputBlob: undefined,
            outputName: undefined,
          };
          nextTrack = updated;
          return updated;
        });
        return mapped;
      });

      if (nextTrack && playingIdRef.current === trackId) {
        const t = nextTrack as AudioTrackItem;
        if (
          patch.tapeLink !== undefined &&
          patch.tapeLink !== audioEngine.getCurrentTapeLink()
        ) {
          startPlaybackForTrack(t, audioEngine.getPlaybackFraction());
        } else {
          const origBpm = t.detectedBpmOverride ?? t.analysis?.bpm ?? 120;
          const rate = Math.max(0.25, Math.min(4, t.settings.targetBpm / Math.max(20, origBpm)));
          audioEngine.updateLiveParams({
            rate,
            semitones: t.settings.semitones,
            cents: t.settings.cents,
            formantLock: t.settings.formantLock,
            targetBpm: t.settings.targetBpm,
          });
        }
      }
    },
    [startPlaybackForTrack]
  );

  const handleOverrideBpm = useCallback(
    (trackId: string, bpm: number) => {
      setItems((prev) => {
        const next = prev.map((item) =>
          item.id === trackId ? { ...item, detectedBpmOverride: bpm } : item
        );
        return queueModeRef.current === 'match-first' && next[0]?.id === trackId
          ? applyMatchToItems(next, 'match-first', globalBpmRef.current)
          : next;
      });
    },
    [applyMatchToItems]
  );

  const handleOverrideKey = useCallback(
    (trackId: string, root: number, mode: KeyMode) => {
      setItems((prev) => {
        const next = prev.map((item) =>
          item.id === trackId ? { ...item, detectedKeyOverride: { root, mode } } : item
        );
        return queueModeRef.current === 'match-first' && next[0]?.id === trackId
          ? applyMatchToItems(next, 'match-first', globalBpmRef.current)
          : next;
      });
    },
    [applyMatchToItems]
  );

  const handleResetTrack = useCallback(
    (trackId: string) => {
      const target = itemsRef.current.find((t) => t.id === trackId);
      if (!target) return;
      const origBpm = target.detectedBpmOverride ?? target.analysis?.bpm ?? 120;
      handleUpdateSettings(trackId, {
        targetBpm: origBpm,
        semitones: 0,
        cents: 0,
        tapeLink: false,
        formantLock: true,
      });
    },
    [handleUpdateSettings]
  );

  const handleQueueModeChange = useCallback(
    (mode: QueueMode) => {
      setQueueMode(mode);
      if (mode !== 'match-first') setPlayWithRef(false);
      setItems((prev) => applyMatchToItems(prev, mode, globalBpmRef.current));
    },
    [applyMatchToItems]
  );

  const handleGlobalBpmChange = useCallback(
    (bpm: number) => {
      setGlobalBpm(bpm);
      if (queueModeRef.current === 'sync-all') {
        setItems((prev) => applyMatchToItems(prev, 'sync-all', bpm));
      }
    },
    [applyMatchToItems]
  );

  const handleSeek = useCallback(
    (frac: number) => {
      setSeekFraction(frac);
      if (playingIdRef.current && activeIdRef.current === playingIdRef.current) {
        const track = itemsRef.current.find((t) => t.id === playingIdRef.current);
        if (track) startPlaybackForTrack(track, frac);
      }
    },
    [startPlaybackForTrack]
  );

  const exportSingleTrack = useCallback(
    async (trackId: string, downloadImmediately: boolean): Promise<boolean> => {
      const track = itemsRef.current.find((t) => t.id === trackId);
      if (!track || track.status === 'analyzing') return false;

      setItems((prev) =>
        prev.map((i) =>
          i.id === trackId ? { ...i, status: 'exporting', progress: 5, error: undefined } : i
        )
      );

      try {
        const origBpm = track.detectedBpmOverride ?? track.analysis?.bpm ?? 120;
        const origRoot = track.detectedKeyOverride?.root ?? track.analysis?.key.root ?? 0;
        const origMode = track.detectedKeyOverride?.mode ?? track.analysis?.key.mode ?? 'min';
        const rate = Math.max(0.25, Math.min(4, track.settings.targetBpm / Math.max(20, origBpm)));
        const effSemi = track.settings.tapeLink
          ? Math.round(12 * Math.log2(rate))
          : track.settings.semitones;
        const targetKey = transposeKey(origRoot, origMode, effSemi);
        const outName = buildOutputFilename(
          track.name,
          track.settings.targetBpm,
          targetKey.root,
          targetKey.mode
        );

        const blob = await audioEngine.exportProcessedWav({
          trackId: track.id,
          file: track.file,
          rate,
          semitones: track.settings.semitones,
          cents: track.settings.cents,
          formantLock: track.settings.formantLock,
          tapeLink: track.settings.tapeLink,
          bitDepth: bitDepthRef.current,
          targetBpm: track.settings.targetBpm,
          onProgress: (pct) => {
            setItems((prev) =>
              prev.map((i) => (i.id === trackId ? { ...i, progress: pct } : i))
            );
          },
        });

        setItems((prev) =>
          prev.map((i) =>
            i.id === trackId
              ? { ...i, status: 'done', progress: 100, outputBlob: blob, outputName: outName }
              : i
          )
        );
        if (downloadImmediately) {
          triggerDownload(blob, outName);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'WAV export failed';
        setItems((prev) =>
          prev.map((i) => (i.id === trackId ? { ...i, status: 'error', progress: 0, error: msg } : i))
        );
        showNotice(msg);
        return false;
      }
    },
    [showNotice]
  );

  const handleExportAll = useCallback(async () => {
    const queue = itemsRef.current.filter((i) => i.status !== 'analyzing' && i.status !== 'done');
    if (queue.length === 0 || isExportingBatch) return;

    setIsExportingBatch(true);
    setBatchProgress(5);
    let anyOk = false;

    for (let i = 0; i < queue.length; i++) {
      const ok = await exportSingleTrack(queue[i].id, queue.length === 1);
      if (ok) anyOk = true;
      setBatchProgress(((i + 1) / queue.length) * 100);
    }

    setIsExportingBatch(false);
    setBatchProgress(0);
    if (anyOk) triggerDoneMood();
  }, [exportSingleTrack, isExportingBatch, triggerDoneMood]);

  const handleDownloadZip = useCallback(async () => {
    const done = itemsRef.current.filter((i) => i.status === 'done' && i.outputBlob && i.outputName);
    if (done.length === 0) return;
    const zip = new JSZip();
    for (const item of done) {
      zip.file(item.outputName!, item.outputBlob!);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, `shift_export_${Date.now()}.zip`);
  }, []);

  const handleRemove = useCallback((id: string) => {
    if (playingIdRef.current === id) {
      audioEngine.stop();
      setPlayingId(null);
    }
    audioEngine.evictTrack(id);
    setItems((prev) => {
      const next = prev.filter((i) => i.id !== id);
      if (activeIdRef.current === id) {
        setActiveId(next[0]?.id ?? null);
        setSeekFraction(0);
      }
      return next;
    });
  }, []);

  const handleClearAll = useCallback(() => {
    audioEngine.stop();
    setPlayingId(null);
    for (const item of itemsRef.current) {
      audioEngine.evictTrack(item.id);
    }
    withLayoutTransition(() => {
      setItems([]);
      setActiveId(null);
      setSeekFraction(0);
      setPlayWithRef(false);
      setQueueMode('per-file');
    });
  }, []);

  const handleLoadTestLoop = useCallback(async () => {
    if (loadingTest) return;
    setLoadingTest(true);
    try {
      const file = await audioEngine.synthesizeTestLoop();
      await addFiles([file]);
    } catch {
      showNotice('Could not generate test loop in this browser.');
    } finally {
      setLoadingTest(false);
    }
  }, [addFiles, loadingTest, showNotice]);

  const activeTrack = items.find((i) => i.id === activeId) ?? items[0] ?? null;
  const hasFiles = items.length > 0;
  const isAnalyzingAny = items.some((i) => i.status === 'analyzing');
  const isBusy = isExportingBatch || items.some((i) => i.status === 'exporting');
  const completedCount = items.filter((i) => i.status === 'done' && i.outputBlob).length;
  const canExport = items.some((i) => i.status === 'ready' || i.status === 'error');
  const isMatchSecondary =
    queueMode === 'match-first' && items.length >= 2 && Boolean(activeTrack && activeTrack.id !== items[0].id);

  const mascotMood: MascotMood = draggingCookie
    ? 'hungry'
    : windowDragging
    ? 'dragging'
    : isBusy || isAnalyzingAny
    ? 'processing'
    : justFinished
    ? 'done'
    : 'idle';

  const getPlaybackFraction = useCallback(() => audioEngine.getPlaybackFraction(), []);

  return (
    <div className="min-h-screen flex flex-col relative overflow-x-clip">
      <Header
        mascotMood={mascotMood}
        isPlaying={playingId !== null}
        bpm={activeTrack?.settings.targetBpm ?? 120}
        fedTrigger={fedTrigger}
        teasedTrigger={teasedTrigger}
        snatchedTrigger={snatchedTrigger}
        walkoutTrigger={walkoutTrigger}
        baitReturnTrigger={baitReturnTrigger}
        onMascotGoneChange={setMascotGone}
      />

      <main className="flex-1 max-w-[1160px] w-full mx-auto px-4 sm:px-8 py-5 sm:py-7 flex flex-col gap-4 sm:gap-5">
        {hasFiles && (
          <ControlBar
            queueMode={queueMode}
            onQueueModeChange={handleQueueModeChange}
            globalBpm={globalBpm}
            onGlobalBpmChange={handleGlobalBpmChange}
            bitDepth={bitDepth}
            onBitDepthChange={(depth) => {
              setBitDepth(depth);
              setItems((prev) =>
                prev.map((item) =>
                  item.status === 'done'
                    ? { ...item, status: 'ready', outputBlob: undefined, outputName: undefined }
                    : item
                )
              );
            }}
            fileCount={items.length}
            completedCount={completedCount}
            isExporting={isBusy}
            canExport={canExport}
            exportProgress={batchProgress || activeTrack?.progress || 0}
            exportJustDone={exportJustDone}
            onOpenTap={() => setTapOpen(true)}
            onExportAll={handleExportAll}
            onDownloadZip={handleDownloadZip}
          />
        )}

        {notice && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
            {notice}
          </div>
        )}

        {activeTrack && (
          <ActiveStage
            track={activeTrack}
            isMatchSecondary={isMatchSecondary}
            refName={items[0]?.name}
            isPlaying={playingId === activeTrack.id}
            isLooping={isLooping}
            metronomeOn={metronomeOn}
            activeBeat={activeBeat}
            volume={volume}
            playWithRef={playWithRef}
            matchMix={matchMix}
            seekFraction={seekFraction}
            getPlaybackFraction={getPlaybackFraction}
            onTogglePlay={() => handleTogglePlay(activeTrack.id)}
            onToggleLoop={() => {
              const next = !isLooping;
              setIsLooping(next);
              if (playingId === activeTrack.id) {
                startPlaybackForTrack(activeTrack, audioEngine.getPlaybackFraction());
              }
            }}
            onToggleMetronome={() => {
              const next = !metronomeOn;
              setMetronomeOn(next);
              audioEngine.updateLiveParams({
                metronome: next,
                targetBpm: activeTrack.settings.targetBpm,
              });
            }}
            onVolumeChange={(v) => {
              setVolume(v);
              audioEngine.updateLiveParams({ volume: v, matchMix });
            }}
            onTogglePlayWithRef={() => {
              const next = !playWithRef;
              setPlayWithRef(next);
              if (playingId === activeTrack.id) {
                startPlaybackForTrack(activeTrack, audioEngine.getPlaybackFraction(), next);
              }
            }}
            onMatchMixChange={(m) => {
              setMatchMix(m);
              audioEngine.updateLiveParams({ matchMix: m });
            }}
            onSeek={handleSeek}
            onUpdateSettings={(patch) => handleUpdateSettings(activeTrack.id, patch)}
            onOverrideBpm={(bpm) => handleOverrideBpm(activeTrack.id, bpm)}
            onOverrideKey={(root, mode) => handleOverrideKey(activeTrack.id, root, mode)}
            onResetTrack={() => handleResetTrack(activeTrack.id)}
            onExportTrack={async () => {
              const ok = await exportSingleTrack(activeTrack.id, true);
              if (ok) triggerDoneMood();
            }}
            onDownloadTrack={() => {
              if (activeTrack.outputBlob && activeTrack.outputName) {
                triggerDownload(activeTrack.outputBlob, activeTrack.outputName);
              }
            }}
          />
        )}

        <TrackQueue
          items={items}
          activeId={activeTrack?.id ?? null}
          playingId={playingId}
          queueMode={queueMode}
          isBusy={isBusy}
          onSelect={(id) => {
            if (id === activeId) return;
            if (playingId && playingId !== id) {
              audioEngine.stop();
              setPlayingId(null);
            }
            setActiveId(id);
            setSeekFraction(0);
          }}
          onTogglePlay={handleTogglePlay}
          onExportOne={async (id) => {
            const ok = await exportSingleTrack(id, true);
            if (ok) triggerDoneMood();
          }}
          onDownloadOne={(item) => {
            if (item.outputBlob && item.outputName) {
              triggerDownload(item.outputBlob, item.outputName);
            }
          }}
          onRemove={handleRemove}
          onClearAll={handleClearAll}
        />

        <Dropzone
          hasFiles={hasFiles}
          onFilesSelected={addFiles}
          onOpenTap={() => setTapOpen(true)}
          onOpenMic={() => setMicOpen(true)}
          onLoadTestLoop={handleLoadTestLoop}
          loadingTest={loadingTest}
        />
      </main>

      <Footer
        mascotGone={mascotGone}
        onFeedMascot={() => setFedTrigger((n) => n + 1)}
        onTeaseMascot={() => setTeasedTrigger((n) => n + 1)}
        onSnatchMascot={() => setSnatchedTrigger((n) => n + 1)}
        onWalkoutMascot={() => setWalkoutTrigger((n) => n + 1)}
        onBaitReturnMascot={() => setBaitReturnTrigger((n) => n + 1)}
        onCookieDragChange={setDraggingCookie}
      />

      <TapTempoModal
        open={tapOpen}
        hasActiveTrack={Boolean(activeTrack)}
        onClose={() => setTapOpen(false)}
        onApplyBpm={(bpm) => {
          if (activeTrack) {
            handleOverrideBpm(activeTrack.id, bpm);
            handleUpdateSettings(activeTrack.id, { targetBpm: bpm });
          } else {
            setGlobalBpm(bpm);
          }
        }}
      />

      <MicListenModal open={micOpen} onClose={() => setMicOpen(false)} />

      {windowDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-swiss-ink/5 dark:bg-swiss-dark-ink/5 backdrop-blur-[2px] flex items-center justify-center p-6">
          <div className="rounded-2xl border-2 border-dashed border-swiss-ink dark:border-swiss-dark-ink bg-swiss-white/95 dark:bg-swiss-dark-surface/95 px-10 py-8 shadow-xl text-center">
            <p className="text-base font-semibold text-swiss-ink dark:text-swiss-dark-ink">
              Drop audio to analyze in Shift
            </p>
            <p className="text-xs text-swiss-muted dark:text-swiss-dark-muted mt-1">
              WAV, MP3, FLAC, OGG, M4A, AIFF
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
