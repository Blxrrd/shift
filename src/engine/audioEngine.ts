import type { WavBitDepth } from '../types/audio';
import { encodeWav } from './wavEncoder';

interface StretchScheduleSegment {
  active?: boolean;
  input?: number;
  output?: number;
  outputTime?: number;
  rate?: number;
  semitones?: number;
  tonalityHz?: number;
  formantSemitones?: number;
  formantCompensation?: boolean;
  formantBaseHz?: number;
  loopStart?: number;
  loopEnd?: number;
}

interface StretchNode extends AudioWorkletNode {
  inputTime: number;
  addBuffers: (buffers: Float32Array[]) => Promise<number>;
  dropBuffers: (toSeconds?: number) => Promise<{ start: number; end: number }>;
  start: (
    when?: number | StretchScheduleSegment,
    offset?: number,
    duration?: number,
    rate?: number,
    semitones?: number
  ) => Promise<StretchScheduleSegment>;
  stop: (when?: number) => Promise<StretchScheduleSegment>;
  schedule: (
    obj: StretchScheduleSegment,
    adjustPrevious?: boolean
  ) => Promise<StretchScheduleSegment>;
  latency: () => Promise<number>;
  setUpdateInterval: (seconds: number, callback?: (time: number) => void) => Promise<void>;
}

type StretchFactory = (
  ctx: BaseAudioContext,
  options?: AudioWorkletNodeOptions
) => Promise<StretchNode>;

let stretchFactoryPromise: Promise<StretchFactory> | null = null;

async function loadStretchFactory(): Promise<StretchFactory> {
  if (!stretchFactoryPromise) {
    stretchFactoryPromise = (async () => {
      // Load unmodified public/dsp script so .toString() AudioWorklet serialization stays intact
      const dspUrl: string = '/dsp/SignalsmithStretch.mjs';
      const mod = (await import(/* @vite-ignore */ dspUrl)) as {
        default?: StretchFactory;
      };
      if (typeof mod.default !== 'function') {
        throw new Error('Failed to initialize SignalsmithStretch engine.');
      }
      return mod.default;
    })();
  }
  return stretchFactoryPromise;
}

export interface PlayOptions {
  trackId: string;
  file: File;
  rate: number;
  semitones: number;
  cents: number;
  formantLock: boolean;
  tapeLink: boolean;
  loop: boolean;
  offsetSec: number;
  volume: number;
  metronome: boolean;
  targetBpm: number;
  matchRef?: {
    trackId: string;
    file: File;
    mix: number; // 0 = active track only, 1 = ref only
  };
  onBeat?: (beatIndex: number) => void;
  onEnded?: () => void;
}

export interface LiveParamUpdate {
  rate?: number;
  semitones?: number;
  cents?: number;
  formantLock?: boolean;
  volume?: number;
  matchMix?: number;
  metronome?: boolean;
  targetBpm?: number;
}

class ShiftAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private cacheOrder: string[] = [];
  private maxCached = 2;

  private activeStretch: StretchNode | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeGain: GainNode | null = null;
  private refSource: AudioBufferSourceNode | null = null;
  private refGain: GainNode | null = null;

  private isPlaying = false;
  private currentTrackId: string | null = null;
  private trackDuration = 0;
  private currentRate = 1;
  private currentLoop = true;
  private currentStartCtxTime = 0;
  private currentStartOffset = 0;
  private currentTapeLink = false;
  private currentVolume = 0.85;
  private endCheckTimer: number | null = null;
  private onEndedCb: (() => void) | null = null;

  // Lookahead metronome state
  private metroTimer: number | null = null;
  private metroEnabled = false;
  private metroBpm = 120;
  private nextNoteTime = 0;
  private currentBeat = 0;
  private onBeatCb: ((beat: number) => void) | null = null;

  ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  async decodeFile(trackId: string, file: File, pinId?: string): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(trackId);
    if (cached) {
      this.touchCache(trackId);
      return cached;
    }
    const ctx = this.ensureContext();
    const arrayBuf = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    this.bufferCache.set(trackId, decoded);
    this.touchCache(trackId);
    this.evictCache(pinId);
    return decoded;
  }

  private touchCache(id: string) {
    this.cacheOrder = [...this.cacheOrder.filter((k) => k !== id), id];
  }

  private evictCache(pinId?: string) {
    while (this.cacheOrder.length > this.maxCached) {
      const candidate = this.cacheOrder.find((id) => id !== pinId && id !== this.currentTrackId);
      if (!candidate) break;
      this.bufferCache.delete(candidate);
      this.cacheOrder = this.cacheOrder.filter((id) => id !== candidate);
    }
  }

  evictTrack(trackId: string) {
    this.bufferCache.delete(trackId);
    this.cacheOrder = this.cacheOrder.filter((id) => id !== trackId);
  }

  async play(opts: PlayOptions): Promise<void> {
    this.stop();
    const ctx = this.ensureContext();

    const buf = await this.decodeFile(opts.trackId, opts.file, opts.matchRef?.trackId);
    const refBuf = opts.matchRef
      ? await this.decodeFile(opts.matchRef.trackId, opts.matchRef.file, opts.trackId)
      : null;

    this.currentTrackId = opts.trackId;
    this.trackDuration = buf.duration;
    this.currentRate = Math.max(0.25, Math.min(4, opts.rate));
    this.currentLoop = opts.loop;
    this.currentTapeLink = opts.tapeLink;
    this.onEndedCb = opts.onEnded ?? null;
    this.onBeatCb = opts.onBeat ?? null;
    this.metroEnabled = opts.metronome;
    this.metroBpm = Math.max(40, Math.min(260, opts.targetBpm || 120));
    this.currentVolume = Math.max(0, Math.min(1, opts.volume));

    const startOffset = Math.max(0, Math.min(Math.max(0, buf.duration - 0.02), opts.offsetSec));
    const totalSemitones = opts.semitones + opts.cents / 100;
    const channels = Math.min(2, Math.max(1, buf.numberOfChannels));

    const mainGain = ctx.createGain();
    const mix = opts.matchRef ? opts.matchRef.mix : 0;
    mainGain.gain.value = opts.matchRef
      ? this.currentVolume * (1 - mix * 0.85)
      : this.currentVolume;
    mainGain.connect(ctx.destination);
    this.activeGain = mainGain;

    if (opts.tapeLink) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = this.currentRate;
      src.loop = opts.loop;
      src.connect(mainGain);
      const startTime = ctx.currentTime + 0.02;
      src.start(startTime, startOffset);
      src.onended = () => {
        if (!this.currentLoop && this.isPlaying && this.activeSource === src) {
          this.stop();
          this.onEndedCb?.();
        }
      };
      this.activeSource = src;
      this.currentStartCtxTime = startTime;
      this.currentStartOffset = startOffset;
    } else {
      const createStretch = await loadStretchFactory();
      const stretch = await createStretch(ctx, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [channels],
      });
      const copiedChannels: Float32Array[] = [];
      for (let c = 0; c < channels; c++) {
        copiedChannels.push(buf.getChannelData(c).slice());
      }
      await stretch.addBuffers(copiedChannels);
      stretch.connect(mainGain);

      const startTime = ctx.currentTime + 0.035;
      await stretch.schedule({
        active: true,
        input: startOffset,
        output: startTime,
        outputTime: startTime,
        rate: this.currentRate,
        semitones: totalSemitones,
        formantSemitones: 0,
        formantCompensation: opts.formantLock,
        formantBaseHz: 0,
        loopStart: opts.loop ? 0 : 0,
        loopEnd: opts.loop ? buf.duration : 0,
      });

      this.activeStretch = stretch;
      this.currentStartCtxTime = startTime;
      this.currentStartOffset = startOffset;

      if (!opts.loop) {
        this.startEndWatcher();
      }
    }

    if (refBuf && opts.matchRef) {
      const rGain = ctx.createGain();
      rGain.gain.value = this.currentVolume * (0.15 + mix * 0.85);
      rGain.connect(ctx.destination);
      const rSrc = ctx.createBufferSource();
      rSrc.buffer = refBuf;
      rSrc.loop = true;
      rSrc.connect(rGain);
      const refStart = this.currentStartCtxTime;
      const refOffset = startOffset % Math.max(0.1, refBuf.duration);
      rSrc.start(refStart, refOffset);
      this.refSource = rSrc;
      this.refGain = rGain;
    }

    this.isPlaying = true;
    this.startMetronome();
  }

  private startEndWatcher() {
    if (this.endCheckTimer) window.clearInterval(this.endCheckTimer);
    this.endCheckTimer = window.setInterval(() => {
      if (!this.isPlaying || this.currentLoop) return;
      const frac = this.getPlaybackFraction();
      if (frac >= 0.998) {
        const cb = this.onEndedCb;
        this.stop();
        cb?.();
      }
    }, 60);
  }

  private startMetronome() {
    if (this.metroTimer) window.clearInterval(this.metroTimer);
    if (!this.ctx) return;
    this.nextNoteTime = this.currentStartCtxTime;
    this.currentBeat = 0;

    this.metroTimer = window.setInterval(() => {
      if (!this.ctx || !this.isPlaying) return;
      const lookahead = 0.1;
      const beatSec = 60 / Math.max(40, Math.min(260, this.metroBpm));
      while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
        const beatIdx = this.currentBeat % 4;
        if (this.metroEnabled) {
          this.scheduleClick(this.nextNoteTime, beatIdx === 0);
        }
        const delayMs = Math.max(0, (this.nextNoteTime - this.ctx.currentTime) * 1000);
        const cb = this.onBeatCb;
        if (cb) {
          window.setTimeout(() => {
            if (this.isPlaying) cb(beatIdx);
          }, delayMs);
        }
        this.nextNoteTime += beatSec;
        this.currentBeat += 1;
      }
    }, 25);
  }

  private scheduleClick(time: number, accent: boolean) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1280 : 860, time);
    gain.gain.setValueAtTime(accent ? 0.22 : 0.12, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.022);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(time);
    osc.stop(time + 0.028);
  }

  updateLiveParams(update: LiveParamUpdate) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (typeof update.volume === 'number') {
      this.currentVolume = Math.max(0, Math.min(1, update.volume));
    }

    if (typeof update.volume === 'number' && this.activeGain) {
      if (this.refGain && typeof update.matchMix === 'number') {
        this.activeGain.gain.setTargetAtTime(
          this.currentVolume * (1 - update.matchMix * 0.85),
          now,
          0.02
        );
        this.refGain.gain.setTargetAtTime(
          this.currentVolume * (0.15 + update.matchMix * 0.85),
          now,
          0.02
        );
      } else {
        this.activeGain.gain.setTargetAtTime(this.currentVolume, now, 0.02);
      }
    } else if (typeof update.matchMix === 'number' && this.activeGain && this.refGain) {
      this.activeGain.gain.setTargetAtTime(
        this.currentVolume * (1 - update.matchMix * 0.85),
        now,
        0.02
      );
      this.refGain.gain.setTargetAtTime(
        this.currentVolume * (0.15 + update.matchMix * 0.85),
        now,
        0.02
      );
    }

    if (typeof update.metronome === 'boolean') {
      this.metroEnabled = update.metronome;
    }
    if (typeof update.targetBpm === 'number') {
      this.metroBpm = Math.max(40, Math.min(260, update.targetBpm));
    }

    if (!this.isPlaying) return;

    if (this.activeSource && typeof update.rate === 'number') {
      const prevRate = this.currentRate;
      const elapsedInInput = Math.max(0, (now - this.currentStartCtxTime) * prevRate);
      this.currentStartOffset = this.currentLoop
        ? (this.currentStartOffset + elapsedInInput) % Math.max(0.01, this.trackDuration)
        : this.currentStartOffset + elapsedInInput;
      this.currentStartCtxTime = now;
      this.currentRate = Math.max(0.25, Math.min(4, update.rate));
      this.activeSource.playbackRate.setTargetAtTime(this.currentRate, now, 0.015);
    }

    if (this.activeStretch) {
      const nextRate =
        typeof update.rate === 'number'
          ? Math.max(0.25, Math.min(4, update.rate))
          : this.currentRate;
      const payload: StretchScheduleSegment = {
        active: true,
        outputTime: now + 0.01,
      };
      if (typeof update.rate === 'number') {
        const elapsedInInput = Math.max(0, (now - this.currentStartCtxTime) * this.currentRate);
        this.currentStartOffset = this.currentLoop
          ? (this.currentStartOffset + elapsedInInput) % Math.max(0.01, this.trackDuration)
          : Math.min(this.trackDuration, this.currentStartOffset + elapsedInInput);
        this.currentStartCtxTime = now;
        this.currentRate = nextRate;
        payload.rate = nextRate;
      }
      if (typeof update.semitones === 'number' || typeof update.cents === 'number') {
        payload.semitones = (update.semitones ?? 0) + (update.cents ?? 0) / 100;
      }
      if (typeof update.formantLock === 'boolean') {
        payload.formantCompensation = update.formantLock;
      }
      this.activeStretch.schedule(payload).catch(() => {});
    }
  }

  getPlaybackFraction(): number {
    if (!this.isPlaying || !this.ctx || this.trackDuration <= 0) return 0;
    const elapsed = Math.max(0, (this.ctx.currentTime - this.currentStartCtxTime) * this.currentRate);
    const pos = this.currentStartOffset + elapsed;
    if (this.currentLoop) {
      return (pos % this.trackDuration) / this.trackDuration;
    }
    return Math.min(1, pos / this.trackDuration);
  }

  getPlaying(): boolean {
    return this.isPlaying;
  }

  getCurrentTapeLink(): boolean {
    return this.currentTapeLink;
  }

  stop() {
    this.isPlaying = false;
    if (this.endCheckTimer) {
      window.clearInterval(this.endCheckTimer);
      this.endCheckTimer = null;
    }
    if (this.metroTimer) {
      window.clearInterval(this.metroTimer);
      this.metroTimer = null;
    }
    if (this.activeStretch) {
      try {
        this.activeStretch.stop().catch(() => {});
        this.activeStretch.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.activeStretch = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // ignore stop errors
      }
      this.activeSource = null;
    }
    if (this.refSource) {
      try {
        this.refSource.stop();
        this.refSource.disconnect();
      } catch {
        // ignore stop errors
      }
      this.refSource = null;
    }
    if (this.activeGain) {
      try {
        this.activeGain.disconnect();
      } catch {
        // ignore
      }
      this.activeGain = null;
    }
    if (this.refGain) {
      try {
        this.refGain.disconnect();
      } catch {
        // ignore
      }
      this.refGain = null;
    }
  }

  async exportProcessedWav(params: {
    trackId: string;
    file: File;
    rate: number;
    semitones: number;
    cents: number;
    formantLock: boolean;
    tapeLink: boolean;
    bitDepth: WavBitDepth;
    targetBpm: number;
    onProgress?: (pct: number) => void;
  }): Promise<Blob> {
    params.onProgress?.(12);
    const srcBuffer = await this.decodeFile(params.trackId, params.file);
    const rate = Math.max(0.25, Math.min(4, params.rate));
    const totalSemitones = params.semitones + params.cents / 100;

    // Fast path: unchanged audio simply writes a clean WAV with ACID BPM metadata
    if (Math.abs(rate - 1) < 0.0005 && Math.abs(totalSemitones) < 0.001) {
      params.onProgress?.(85);
      const blob = encodeWav(srcBuffer, {
        bitDepth: params.bitDepth,
        bpm: params.targetBpm,
      });
      params.onProgress?.(100);
      return blob;
    }

    const channels = Math.min(2, Math.max(1, srcBuffer.numberOfChannels));
    const sampleRate = srcBuffer.sampleRate;
    const outFrames = Math.max(1, Math.round(srcBuffer.length / rate));

    params.onProgress?.(35);
    const offline = new OfflineAudioContext(channels, outFrames, sampleRate);

    if (params.tapeLink) {
      const src = offline.createBufferSource();
      src.buffer = srcBuffer;
      src.playbackRate.value = rate;
      src.connect(offline.destination);
      src.start(0);
    } else {
      const createStretch = await loadStretchFactory();
      const stretch = await createStretch(offline, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [channels],
      });
      const copiedChannels: Float32Array[] = [];
      for (let c = 0; c < channels; c++) {
        copiedChannels.push(srcBuffer.getChannelData(c).slice());
      }
      await stretch.addBuffers(copiedChannels);
      stretch.connect(offline.destination);
      const seg = await stretch.start(undefined, 0, undefined, rate, totalSemitones);
      const startOut = typeof seg?.output === 'number' ? seg.output : 0;
      await stretch.schedule({
        active: true,
        input: 0,
        output: startOut,
        outputTime: startOut,
        rate,
        semitones: totalSemitones,
        formantSemitones: 0,
        formantCompensation: params.formantLock,
        formantBaseHz: 0,
        loopStart: 0,
        loopEnd: 0,
      });
    }

    params.onProgress?.(60);
    const rendered = await offline.startRendering();
    params.onProgress?.(88);
    const blob = encodeWav(rendered, {
      bitDepth: params.bitDepth,
      bpm: params.targetBpm,
    });
    params.onProgress?.(100);
    return blob;
  }

  /**
   * Generates a clean, musical 4-bar 140 BPM F minor stereo WAV loop locally so users
   * can test BPM/key detection, pitch shifting, and formant lock without local files.
   */
  async synthesizeTestLoop(): Promise<File> {
    const sr = 44100;
    const bpm = 140;
    const beatSec = 60 / bpm;
    const dur = beatSec * 16; // 4 bars
    const offline = new OfflineAudioContext(2, Math.round(sr * dur), sr);

    const master = offline.createGain();
    master.gain.value = 0.78;
    master.connect(offline.destination);

    // Subtle stereo reverb
    const send = offline.createGain();
    send.gain.value = 0.2;
    const conv = offline.createConvolver();
    const impLen = Math.floor(sr * 1.2);
    const imp = offline.createBuffer(2, impLen, sr);
    for (let c = 0; c < 2; c++) {
      const ch = imp.getChannelData(c);
      for (let i = 0; i < impLen; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / impLen, 3);
      }
    }
    conv.buffer = imp;
    send.connect(conv);
    conv.connect(master);

    const midiFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

    const addTone = (
      freq: number,
      start: number,
      len: number,
      amp: number,
      type: OscillatorType,
      pan: number,
      cutoff: number
    ) => {
      const osc = offline.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      const filt = offline.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(cutoff, start);
      filt.frequency.exponentialRampToValueAtTime(Math.max(220, cutoff * 0.25), start + len);
      const env = offline.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(amp, start + 0.007);
      env.gain.exponentialRampToValueAtTime(0.0001, start + len);
      const p = offline.createStereoPanner();
      p.pan.value = pan;
      osc.connect(filt).connect(env).connect(p);
      p.connect(master);
      p.connect(send);
      osc.start(start);
      osc.stop(start + len + 0.02);
    };

    const addDrum = (start: number, kind: 'kick' | 'snare' | 'hat', amp: number) => {
      if (kind === 'kick') {
        const osc = offline.createOscillator();
        osc.frequency.setValueAtTime(140, start);
        osc.frequency.exponentialRampToValueAtTime(43, start + 0.13);
        const env = offline.createGain();
        env.gain.setValueAtTime(amp, start);
        env.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
        osc.connect(env).connect(master);
        osc.start(start);
        osc.stop(start + 0.24);
      } else {
        const nLen = Math.floor(sr * (kind === 'snare' ? 0.1 : 0.04));
        const nb = offline.createBuffer(1, nLen, sr);
        const d = nb.getChannelData(0);
        for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;
        const src = offline.createBufferSource();
        src.buffer = nb;
        const filt = offline.createBiquadFilter();
        filt.type = kind === 'hat' ? 'highpass' : 'bandpass';
        filt.frequency.value = kind === 'hat' ? 7200 : 1850;
        const env = offline.createGain();
        env.gain.setValueAtTime(amp, start);
        env.gain.exponentialRampToValueAtTime(0.0001, start + (kind === 'snare' ? 0.1 : 0.04));
        src.connect(filt).connect(env).connect(master);
        src.start(start);
      }
    };

    // F minor progression: Fm -> Db -> Ab -> Eb
    const bars = [
      { bass: 41, arp: [65, 68, 72, 75, 72, 68, 77, 72] },
      { bass: 37, arp: [61, 65, 68, 72, 68, 65, 73, 68] },
      { bass: 44, arp: [63, 68, 72, 75, 72, 68, 75, 72] },
      { bass: 39, arp: [63, 67, 70, 75, 70, 67, 70, 67] },
    ];

    bars.forEach((bar, b) => {
      const bs = b * 4 * beatSec;
      addTone(midiFreq(bar.bass), bs, beatSec * 3.7, 0.28, 'triangle', 0, 260);
      bar.arp.forEach((note, i) => {
        const t = bs + i * beatSec * 0.5;
        const pan = i % 2 === 0 ? -0.32 : 0.32;
        addTone(midiFreq(note), t, beatSec * 1.1, 0.14, 'sine', pan, 4200);
        addTone(midiFreq(note + 12), t, beatSec * 0.45, 0.04, 'triangle', -pan, 5000);
      });
      addDrum(bs, 'kick', 0.42);
      addDrum(bs + beatSec * 2, 'snare', 0.18);
      addDrum(bs + beatSec * 2.5, 'kick', 0.3);
      for (let h = 0; h < 8; h++) {
        addDrum(bs + h * beatSec * 0.5, 'hat', h % 2 ? 0.04 : 0.07);
      }
    });

    const rendered = await offline.startRendering();
    const wavBlob = encodeWav(rendered, { bitDepth: 16, bpm });
    return new File([wavBlob], 'midnight_bell_loop.wav', { type: 'audio/wav' });
  }
}

export const audioEngine = new ShiftAudioEngine();
