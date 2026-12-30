import type { WavBitDepth } from '../types/audio';

/**
 * Pure PCM WAV encoder with optional 24-byte ACID chunk so FL Studio auto-reads tempo.
 * Accepts raw planar channel arrays so it works cleanly in both browser and Node tests.
 */
export function encodeWavFromChannels(
  channels: Float32Array[],
  sampleRate: number,
  options: { bitDepth: WavBitDepth; bpm?: number }
): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const numFrames = channels[0]?.length ?? 0;
  const bitDepth = options.bitDepth;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const hasAcid =
    typeof options.bpm === 'number' && Number.isFinite(options.bpm) && options.bpm > 0;
  // ACID chunk: 4-byte ID + 4-byte size + 24-byte payload = 32 bytes
  const acidChunkTotalSize = hasAcid ? 32 : 0;

  const totalSize = 44 + dataSize + acidChunkTotalSize;
  const bytes = new Uint8Array(totalSize);
  const view = new DataView(bytes.buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  // RIFF header
  writeAscii(0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeAscii(8, 'WAVE');

  // fmt chunk (PCM)
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // IEEE PCM integer
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data chunk
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < numFrames; i++) {
      for (let c = 0; c < numChannels; c++) {
        const s = Math.max(-1, Math.min(1, channels[c][i] ?? 0));
        const val = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
        view.setInt16(offset, Math.max(-32768, Math.min(32767, val)), true);
        offset += 2;
      }
    }
  } else {
    for (let i = 0; i < numFrames; i++) {
      for (let c = 0; c < numChannels; c++) {
        const s = Math.max(-1, Math.min(1, channels[c][i] ?? 0));
        const val = s < 0 ? Math.round(s * 0x800000) : Math.round(s * 0x7fffff);
        const clamped = Math.max(-8388608, Math.min(8388607, val));
        bytes[offset] = clamped & 0xff;
        bytes[offset + 1] = (clamped >> 8) & 0xff;
        bytes[offset + 2] = (clamped >> 16) & 0xff;
        offset += 3;
      }
    }
  }

  // Optional 24-byte ACID chunk for FL Studio auto-tempo
  if (hasAcid && options.bpm) {
    const durationSec = numFrames / sampleRate;
    const numBeats = Math.max(1, Math.round((durationSec * options.bpm) / 60));
    writeAscii(offset, 'acid');
    view.setUint32(offset + 4, 24, true); // payload size
    view.setUint32(offset + 8, 0x05, true); // loop + disk-based flag
    view.setUint16(offset + 12, 0x3c, true); // root note C4 default
    view.setUint16(offset + 14, 0x8000, true); // unknown
    view.setFloat32(offset + 16, 0, true); // unknown
    view.setUint32(offset + 20, numBeats, true); // num beats
    view.setUint16(offset + 24, 4, true); // meter denominator
    view.setUint16(offset + 26, 4, true); // meter numerator
    view.setFloat32(offset + 28, options.bpm, true); // tempo float32
  }

  return bytes;
}

export function encodeWav(
  buffer: AudioBuffer,
  options: { bitDepth: WavBitDepth; bpm?: number }
): Blob {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }
  const bytes = encodeWavFromChannels(channels, buffer.sampleRate, options);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export function extractWaveformPeaks(buffer: AudioBuffer, bars = 180): Float32Array {
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const len = left.length;
  const out = new Float32Array(bars);
  if (len === 0) return out;

  const block = Math.max(1, Math.floor(len / bars));
  let maxPeak = 1e-4;

  for (let i = 0; i < bars; i++) {
    const start = i * block;
    const end = Math.min(len, start + block);
    const step = Math.max(1, Math.floor((end - start) / 96));
    let peak = 0;
    for (let j = start; j < end; j += step) {
      const v = (Math.abs(left[j]) + Math.abs(right[j])) * 0.5;
      if (v > peak) peak = v;
    }
    out[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  for (let i = 0; i < bars; i++) {
    out[i] = out[i] / maxPeak;
  }
  return out;
}

/**
 * Downsamples an energetic middle excerpt of an AudioBuffer to mono ~11 kHz
 * so worker BPM/key analysis finishes in ~100-250ms with minimal transfer cost.
 */
export function downsampleToMono(
  buffer: AudioBuffer,
  targetRate = 11025,
  maxSeconds = 45
): { samples: Float32Array; sampleRate: number } {
  const srcRate = buffer.sampleRate;
  const ratio = Math.max(1, Math.round(srcRate / targetRate));
  const effRate = srcRate / ratio;
  const numCh = buffer.numberOfChannels;

  const maxSrcFrames = Math.floor(maxSeconds * srcRate);
  let startFrame = 0;
  let useFrames = buffer.length;

  if (buffer.length > maxSrcFrames) {
    // Take excerpt starting ~22% into the track to avoid ambient intros
    startFrame = Math.floor(buffer.length * 0.22);
    if (startFrame + maxSrcFrames > buffer.length) {
      startFrame = Math.max(0, buffer.length - maxSrcFrames);
    }
    useFrames = maxSrcFrames;
  }

  const outLen = Math.floor(useFrames / ratio);
  const samples = new Float32Array(outLen);
  const chData: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) chData.push(buffer.getChannelData(c));

  for (let i = 0; i < outLen; i++) {
    const srcIdx = startFrame + i * ratio;
    let sum = 0;
    for (let c = 0; c < numCh; c++) {
      sum += chData[c][srcIdx];
    }
    samples[i] = sum / numCh;
  }

  return { samples, sampleRate: effRate };
}
