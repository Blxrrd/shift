import { estimateBpmFromMono, estimateKeyFromMono } from './dspMath';

interface AnalyzeRequest {
  id: string;
  samples: Float32Array;
  sampleRate: number;
}

self.onmessage = (event: MessageEvent<AnalyzeRequest>) => {
  const { id, samples, sampleRate } = event.data;
  try {
    const { bpm, confidence: bpmConfidence } = estimateBpmFromMono(samples, sampleRate);
    const { key, topKeys } = estimateKeyFromMono(samples, sampleRate);
    self.postMessage({
      id,
      ok: true,
      bpm,
      bpmConfidence,
      key,
      topKeys,
    });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Analysis failed',
    });
  }
};
