import type { KeyCandidate } from '../types/audio';
import { estimateBpmFromMono, estimateKeyFromMono } from './dspMath';

export interface MicUpdate {
  level: number; // 0..1
  bpm: number | null;
  bpmConfidence: number;
  key: KeyCandidate | null;
  topKeys: KeyCandidate[];
  elapsedSec: number;
}

export class MicListener {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private analyzeTimer: number | null = null;
  private chunks: Float32Array[] = [];
  private totalSamples = 0;
  private sampleRate = 44100;
  private startedAt = 0;
  private lastCaptureTime = 0;
  private maxBufferSeconds = 12;

  async start(
    onUpdate: (update: MicUpdate) => void,
    onError: (msg: string) => void
  ): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('Microphone access is not available in this browser.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      source.connect(analyser);

      this.stream = stream;
      this.ctx = ctx;
      this.analyser = analyser;
      this.sampleRate = ctx.sampleRate;
      this.chunks = [];
      this.totalSamples = 0;
      this.startedAt = performance.now();
      this.lastCaptureTime = 0;

      const timeBuf = new Float32Array(analyser.fftSize);
      const maxSamples = Math.floor(this.sampleRate * this.maxBufferSeconds);
      let latestBpm: number | null = null;
      let latestBpmConf = 0;
      let latestKey: KeyCandidate | null = null;
      let latestTopKeys: KeyCandidate[] = [];

      const captureLoop = (now: number) => {
        if (!this.analyser) return;
        this.analyser.getFloatTimeDomainData(timeBuf);

        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) sumSq += timeBuf[i] * timeBuf[i];
        const rms = Math.sqrt(sumSq / timeBuf.length);
        const level = Math.min(1, rms * 4.5);

        // Append non-overlapping snapshots roughly every ~85ms
        if (now - this.lastCaptureTime >= 85) {
          this.lastCaptureTime = now;
          const copy = timeBuf.slice(0);
          this.chunks.push(copy);
          this.totalSamples += copy.length;
          while (this.totalSamples > maxSamples && this.chunks.length > 1) {
            const removed = this.chunks.shift();
            if (removed) this.totalSamples -= removed.length;
          }
        }

        onUpdate({
          level,
          bpm: latestBpm,
          bpmConfidence: latestBpmConf,
          key: latestKey,
          topKeys: latestTopKeys,
          elapsedSec: (now - this.startedAt) / 1000,
        });

        this.rafId = window.requestAnimationFrame(captureLoop);
      };

      this.rafId = window.requestAnimationFrame(captureLoop);

      this.analyzeTimer = window.setInterval(() => {
        if (this.totalSamples < this.sampleRate * 1.2) return;
        const step = Math.max(1, Math.round(this.sampleRate / 11025));
        const effRate = this.sampleRate / step;
        const outLen = Math.floor(this.totalSamples / step);
        const mono = new Float32Array(outLen);
        let readIdx = 0;
        let outIdx = 0;
        for (const chunk of this.chunks) {
          for (let i = 0; i < chunk.length; i++) {
            if (readIdx % step === 0 && outIdx < outLen) {
              mono[outIdx++] = chunk[i];
            }
            readIdx++;
          }
        }
        const keyRes = estimateKeyFromMono(mono, effRate);
        latestKey = keyRes.key;
        latestTopKeys = keyRes.topKeys;

        if (this.totalSamples >= this.sampleRate * 2.5) {
          const bpmRes = estimateBpmFromMono(mono, effRate);
          latestBpm = bpmRes.bpm;
          latestBpmConf = bpmRes.confidence;
        }
      }, 1100);

      return true;
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access in your browser and try again.'
          : 'Could not start microphone listening.';
      onError(msg);
      this.stop();
      return false;
    }
  }

  stop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.analyzeTimer !== null) {
      window.clearInterval(this.analyzeTimer);
      this.analyzeTimer = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.chunks = [];
    this.totalSamples = 0;
  }
}
