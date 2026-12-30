import type { KeyCandidate } from '../types/audio';
import { getCamelot } from './musicTheory';

// Temperley / Krumhansl-inspired pitch-class profiles for modern pop, hip-hop & trap
const PROFILE_MAJOR = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const PROFILE_MINOR = [
  6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

/**
 * Pure mono BPM estimation via RMS onset flux + harmonic-weighted autocorrelation.
 * Safe to run in both Web Workers and Node tests.
 */
export function estimateBpmFromMono(
  samples: Float32Array,
  sampleRate: number
): { bpm: number; confidence: number } {
  if (samples.length < sampleRate * 0.8) {
    return { bpm: 120, confidence: 20 };
  }

  // 10ms hop for crisp transient resolution
  const hop = Math.max(1, Math.round(sampleRate * 0.01));
  const numFrames = Math.floor(samples.length / hop);
  if (numFrames < 60) {
    return { bpm: 120, confidence: 20 };
  }

  const rms = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    let sum = 0;
    for (let i = start; i < start + hop; i++) {
      const v = samples[i];
      sum += v * v;
    }
    rms[f] = Math.sqrt(sum / hop);
  }

  // Half-wave rectified onset flux with moving-average subtraction
  const rawFlux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    const diff = rms[f] - rms[f - 1];
    rawFlux[f] = diff > 0 ? diff : 0;
  }

  const flux = new Float32Array(numFrames);
  const winRadius = 8;
  for (let f = 0; f < numFrames; f++) {
    const lo = Math.max(0, f - winRadius);
    const hi = Math.min(numFrames - 1, f + winRadius);
    let mean = 0;
    for (let k = lo; k <= hi; k++) mean += rawFlux[k];
    mean /= hi - lo + 1;
    const val = rawFlux[f] - mean * 0.8;
    flux[f] = val > 0 ? val : 0;
  }

  const fps = sampleRate / hop;
  const minLag = Math.max(4, Math.floor((fps * 60) / 185));
  const maxLag = Math.min(numFrames - 10, Math.ceil((fps * 60) / 65));

  if (maxLag <= minLag + 2) {
    return { bpm: 120, confidence: 20 };
  }

  // Compute autocorrelation up to 4x barline horizon for syncopated/trap beat disambiguation
  const maxAcLag = Math.min(numFrames - 12, maxLag * 4 + 2);
  const ac = new Float64Array(maxAcLag + 2);
  let energyZero = 0;
  for (let i = 0; i < numFrames; i++) energyZero += flux[i] * flux[i];
  if (energyZero < 1e-8) {
    return { bpm: 120, confidence: 15 };
  }

  for (let lag = minLag; lag <= maxAcLag; lag++) {
    let sum = 0;
    const limit = numFrames - lag;
    for (let i = 0; i < limit; i++) {
      sum += flux[i] * flux[i + lag];
    }
    ac[lag] = sum / Math.max(1, limit);
  }

  // Score candidate lags with harmonic comb reinforcement (0.5x, 2x, 4x barline)
  let bestLag = Math.round((fps * 60) / 120);
  let bestScore = -1;
  let scoreSum = 0;
  let scoreCount = 0;
  const scores = new Float64Array(maxLag + 2);

  const sampleAc = (pos: number): number => {
    const idx = Math.round(pos);
    return idx >= minLag && idx <= maxAcLag ? ac[idx] : 0;
  };

  for (let lag = minLag; lag <= maxLag; lag++) {
    const h05 = sampleAc(lag * 0.5);
    const h2 = sampleAc(lag * 2);
    const h4 = sampleAc(lag * 4);
    const combined = ac[lag] + h05 * 0.3 + h2 * 0.6 + h4 * 0.75;

    const candBpm = (fps * 60) / lag;
    // Mild prior favoring 100..155 BPM (common producer tempo range)
    const prior = 0.88 + 0.16 * Math.exp(-Math.pow((candBpm - 130) / 36, 2));
    const score = combined * prior;
    scores[lag] = score;
    scoreSum += score;
    scoreCount += 1;

    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Parabolic interpolation around bestLag for sub-frame precision
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const sL = scores[bestLag - 1];
    const sC = scores[bestLag];
    const sR = scores[bestLag + 1];
    const denom = sL - 2 * sC + sR;
    if (Math.abs(denom) > 1e-12) {
      const delta = (0.5 * (sL - sR)) / denom;
      if (delta > -0.5 && delta < 0.5) {
        refinedLag = bestLag + delta;
      }
    }
  }

  const rawBpm = (fps * 60) / refinedLag;
  const bpm = Math.round(Math.max(60, Math.min(200, rawBpm)) * 10) / 10;

  // Snap to integer BPM if within 0.35 (most loops/beats are integer tempos)
  const rounded = Math.round(bpm);
  const finalBpm = Math.abs(bpm - rounded) <= 0.35 ? rounded : bpm;

  const avgScore = scoreSum / Math.max(1, scoreCount);
  const ratio = bestScore / Math.max(1e-9, avgScore);
  const confidence = Math.max(25, Math.min(98, Math.round(28 + ratio * 18)));

  return { bpm: finalBpm, confidence };
}

function pearsonCorrelation(
  chroma: Float64Array,
  profile: readonly number[],
  shift: number
): number {
  let mx = 0;
  let my = 0;
  for (let i = 0; i < 12; i++) {
    mx += chroma[(i + shift) % 12];
    my += profile[i];
  }
  mx /= 12;
  my /= 12;

  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < 12; i++) {
    const a = chroma[(i + shift) % 12] - mx;
    const b = profile[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 1e-12 ? num / denom : 0;
}

/**
 * Pure mono musical key estimation via multi-frame Goertzel chroma + Krumhansl/Temperley correlation.
 */
export function estimateKeyFromMono(
  samples: Float32Array,
  sampleRate: number
): { key: KeyCandidate; topKeys: KeyCandidate[] } {
  const winSize = Math.min(2048, samples.length);
  if (winSize < 256) {
    const fallback: KeyCandidate = { root: 0, mode: 'min', camelot: getCamelot(0, 'min'), confidence: 20 };
    return { key: fallback, topKeys: [fallback] };
  }

  const window = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  // Up to 16 evenly spaced frames across the mono excerpt
  const maxFrames = 16;
  const usable = Math.max(0, samples.length - winSize);
  const frameCount = Math.min(maxFrames, Math.max(1, Math.floor(samples.length / winSize) * 2));
  const chroma = new Float64Array(12);
  const frame = new Float32Array(winSize);

  // Precompute Goertzel coefficients for MIDI 36..83 (C2..B5)
  // Slight bass-register weight helps distinguish e.g. Cmaj7 from E minor
  const midiStart = 36;
  const midiEnd = 84;
  const coeffs: Array<{ pc: number; coeff: number; weight: number }> = [];
  for (let midi = midiStart; midi < midiEnd; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    if (freq >= sampleRate * 0.48) continue;
    const omega = (2 * Math.PI * freq) / sampleRate;
    const weight = midi < 55 ? 1.35 : 1.0;
    coeffs.push({ pc: midi % 12, coeff: 2 * Math.cos(omega), weight });
  }

  for (let f = 0; f < frameCount; f++) {
    const start = frameCount === 1 ? 0 : Math.floor((usable * f) / (frameCount - 1));
    let rmsSq = 0;
    for (let i = 0; i < winSize; i++) {
      const s = samples[start + i] * window[i];
      frame[i] = s;
      rmsSq += s * s;
    }
    // Skip near-silent frames
    if (rmsSq < 1e-6 * winSize) continue;

    for (let c = 0; c < coeffs.length; c++) {
      const { pc, coeff, weight } = coeffs[c];
      let q1 = 0;
      let q2 = 0;
      for (let i = 0; i < winSize; i++) {
        const q0 = coeff * q1 - q2 + frame[i];
        q2 = q1;
        q1 = q0;
      }
      const magSq = Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff);
      chroma[pc] += Math.sqrt(magSq) * weight;
    }
  }

  const all: Array<{ root: number; mode: 'maj' | 'min'; corr: number }> = [];
  for (let r = 0; r < 12; r++) {
    all.push({ root: r, mode: 'maj', corr: pearsonCorrelation(chroma, PROFILE_MAJOR, r) });
    all.push({ root: r, mode: 'min', corr: pearsonCorrelation(chroma, PROFILE_MINOR, r) });
  }
  all.sort((a, b) => b.corr - a.corr);

  const topKeys: KeyCandidate[] = all.slice(0, 3).map((item) => ({
    root: item.root,
    mode: item.mode,
    camelot: getCamelot(item.root, item.mode),
    confidence: Math.max(15, Math.min(98, Math.round((item.corr + 1) * 49))),
  }));

  return { key: topKeys[0], topKeys };
}
