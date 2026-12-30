import type { KeyMode } from '../types/audio';

export const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'Eb',
  'E',
  'F',
  'F#',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

export const CAMELOT_MAJOR = [
  '8B',
  '3B',
  '10B',
  '5B',
  '12B',
  '7B',
  '2B',
  '9B',
  '4B',
  '11B',
  '6B',
  '1B',
] as const;

export const CAMELOT_MINOR = [
  '5A',
  '12A',
  '7A',
  '2A',
  '9A',
  '4A',
  '11A',
  '6A',
  '1A',
  '8A',
  '3A',
  '10A',
] as const;

export function normalizeRoot(root: number): number {
  return ((Math.round(root) % 12) + 12) % 12;
}

export function getCamelot(root: number, mode: KeyMode): string {
  const r = normalizeRoot(root);
  return mode === 'min' ? CAMELOT_MINOR[r] : CAMELOT_MAJOR[r];
}

export function fromCamelot(code: string): { root: number; mode: KeyMode } | null {
  const minIdx = CAMELOT_MINOR.indexOf(code as (typeof CAMELOT_MINOR)[number]);
  if (minIdx !== -1) return { root: minIdx, mode: 'min' };
  const majIdx = CAMELOT_MAJOR.indexOf(code as (typeof CAMELOT_MAJOR)[number]);
  if (majIdx !== -1) return { root: majIdx, mode: 'maj' };
  return null;
}

export function formatKey(root: number, mode: KeyMode, short = false): string {
  const note = NOTE_NAMES[normalizeRoot(root)];
  if (short) return `${note} ${mode === 'min' ? 'min' : 'maj'}`;
  return `${note} ${mode === 'min' ? 'minor' : 'major'}`;
}

export function formatKeyFileTag(root: number, mode: KeyMode): string {
  const note = NOTE_NAMES[normalizeRoot(root)].replace('#', 's');
  return `${note}${mode === 'min' ? 'min' : 'maj'}`;
}

export function transposeKey(
  root: number,
  mode: KeyMode,
  semitones: number
): { root: number; mode: KeyMode; camelot: string } {
  const nextRoot = normalizeRoot(root + semitones);
  return { root: nextRoot, mode, camelot: getCamelot(nextRoot, mode) };
}

export function shortestSemitoneDelta(fromRoot: number, toRoot: number): number {
  const raw = ((normalizeRoot(toRoot) - normalizeRoot(fromRoot)) % 12 + 12) % 12;
  return raw > 6 ? raw - 12 : raw;
}

export interface CompatibleKey {
  root: number;
  mode: KeyMode;
  camelot: string;
  relation: 'Relative' | '−1' | '+1';
}

export function getCompatibleKeys(root: number, mode: KeyMode): CompatibleKey[] {
  const code = getCamelot(root, mode);
  const num = parseInt(code.slice(0, -1), 10);
  const letter = code.slice(-1);
  const relCode = `${num}${letter === 'A' ? 'B' : 'A'}`;
  const prevCode = `${((num - 2 + 12) % 12) + 1}${letter}`;
  const nextCode = `${(num % 12) + 1}${letter}`;

  const entries: Array<{ code: string; relation: 'Relative' | '−1' | '+1' }> = [
    { code: relCode, relation: 'Relative' },
    { code: prevCode, relation: '−1' },
    { code: nextCode, relation: '+1' },
  ];

  const out: CompatibleKey[] = [];
  for (const entry of entries) {
    const parsed = fromCamelot(entry.code);
    if (parsed) {
      out.push({
        root: parsed.root,
        mode: parsed.mode,
        camelot: entry.code,
        relation: entry.relation,
      });
    }
  }
  return out;
}

export interface MatchSettingsResult {
  targetBpm: number;
  rate: number;
  semitones: number;
  targetRoot: number;
  targetMode: KeyMode;
  effectiveSourceBpm: number;
  tempoMode: '1x' | '2x' | '0.5x';
  keyRelation: 'same-mode' | 'relative';
}

export function computeMatchSettings(
  sourceBpm: number,
  sourceRoot: number,
  sourceMode: KeyMode,
  refBpm: number,
  refRoot: number,
  refMode: KeyMode
): MatchSettingsResult {
  const safeSrc = Math.max(20, sourceBpm);
  const safeRef = Math.max(20, refBpm);

  // Pick 1x, 2x, or 0.5x tempo alignment closest to 1.0 stretch ratio
  const candidates: Array<{ eff: number; mode: '1x' | '2x' | '0.5x'; dist: number }> = [
    { eff: safeSrc, mode: '1x', dist: Math.abs(Math.log2(safeRef / safeSrc)) },
    { eff: safeSrc * 2, mode: '2x', dist: Math.abs(Math.log2(safeRef / (safeSrc * 2))) },
    { eff: safeSrc * 0.5, mode: '0.5x', dist: Math.abs(Math.log2(safeRef / (safeSrc * 0.5))) },
  ];
  candidates.sort((a, b) => a.dist - b.dist);
  const bestTempo = candidates[0];
  const rate = Math.max(0.25, Math.min(4, safeRef / bestTempo.eff));

  // If modes differ, map to the relative key sharing the exact same pitch collection
  let targetRoot = normalizeRoot(refRoot);
  let keyRelation: 'same-mode' | 'relative' = 'same-mode';
  if (sourceMode !== refMode) {
    targetRoot =
      refMode === 'maj' ? normalizeRoot(refRoot + 9) : normalizeRoot(refRoot + 3);
    keyRelation = 'relative';
  }

  const semitones = shortestSemitoneDelta(sourceRoot, targetRoot);

  return {
    targetBpm: Math.round(safeRef * 10) / 10,
    rate,
    semitones,
    targetRoot,
    targetMode: sourceMode,
    effectiveSourceBpm: Math.round(bestTempo.eff * 10) / 10,
    tempoMode: bestTempo.mode,
    keyRelation,
  };
}

export function buildOutputFilename(
  originalName: string,
  bpm: number,
  root: number,
  mode: KeyMode
): string {
  const withoutExt = originalName.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .replace(/[_\-\s]+\d{2,3}(?:\.\d+)?\s*bpm(?:[_\-\s]+[A-G][#bs]?(?:min|maj|m))?$/i, '')
    .replace(/[_\-\s]+\d{2,3}[_\-\s]+[A-G][#bs]?(?:min|maj)$/i, '')
    .trim();
  const base = cleaned || 'audio';
  const bpmTag = Math.round(bpm);
  const keyTag = formatKeyFileTag(root, mode);
  return `${base}_${bpmTag}bpm_${keyTag}.wav`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
