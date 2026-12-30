export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export type KeyMode = 'maj' | 'min';

export interface KeyCandidate {
  root: number; // 0 = C, 1 = C#, ... 11 = B
  mode: KeyMode;
  camelot: string;
  confidence: number; // 0..99
}

export interface AnalysisResult {
  bpm: number;
  bpmConfidence: number; // 0..99
  key: KeyCandidate;
  topKeys: KeyCandidate[];
  duration: number;
  sampleRate: number;
  channels: number;
}

export type QueueMode = 'per-file' | 'sync-all' | 'match-first';

export type WavBitDepth = 16 | 24;

export interface TrackSettings {
  targetBpm: number;
  semitones: number; // -12..+12
  cents: number; // -50..+50
  formantLock: boolean;
  tapeLink: boolean;
}

export type TrackStatus = 'analyzing' | 'ready' | 'exporting' | 'done' | 'error';

export interface AudioTrackItem {
  id: string;
  file: File;
  name: string;
  size: number;
  peaks: Float32Array | null;
  analysis: AnalysisResult | null;
  detectedBpmOverride: number | null;
  detectedKeyOverride: { root: number; mode: KeyMode } | null;
  settings: TrackSettings;
  status: TrackStatus;
  progress: number;
  error?: string;
  outputBlob?: Blob;
  outputName?: string;
}

export const ACCEPTED_AUDIO_EXTENSIONS =
  '.wav,.mp3,.flac,.ogg,.m4a,.aac,.opus,.aiff,.aif,.webm';

export const AUDIO_MIME_PREFIX = 'audio/';
