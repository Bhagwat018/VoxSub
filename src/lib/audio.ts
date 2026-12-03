export interface AudioChunk {
  index: number;
  startSec: number;
  endSec: number;
  audio: Float32Array;
}

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_DURATION_SEC = 25;

/**
 * Decodes local video/audio file in-browser and resamples to 16 kHz mono Float32Array.
 */
export async function extractAudio16k(
  file: File,
  onProgress?: (msg: string) => void
): Promise<{ samples: Float32Array; durationSec: number }> {
  onProgress?.("Reading local video audio...");
  const arrayBuffer = await file.arrayBuffer();

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    onProgress?.("Decoding audio track in browser...");
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const durationSec = decoded.duration;
    const totalSamples = Math.ceil(durationSec * TARGET_SAMPLE_RATE);

    onProgress?.("Resampling audio to 16 kHz mono...");
    const offline = new OfflineAudioContext(1, totalSamples, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    return {
      samples: rendered.getChannelData(0),
      durationSec,
    };
  } finally {
    await ctx.close();
  }
}

/**
 * Splits 16 kHz PCM into 25-second chunks, skipping pure silence windows.
 */
export function buildAudioChunks(samples: Float32Array, startFromSec = 0): AudioChunk[] {
  const totalSec = samples.length / TARGET_SAMPLE_RATE;
  const startOffset = Math.max(0, Math.floor(startFromSec / CHUNK_DURATION_SEC) * CHUNK_DURATION_SEC);
  const chunks: AudioChunk[] = [];

  const createChunksForRange = (fromSec: number, toSec: number) => {
    for (let t = fromSec; t < toSec; t += CHUNK_DURATION_SEC) {
      const startSample = Math.floor(t * TARGET_SAMPLE_RATE);
      const endSec = Math.min(toSec, t + CHUNK_DURATION_SEC);
      const endSample = Math.floor(endSec * TARGET_SAMPLE_RATE);
      if (endSample - startSample < TARGET_SAMPLE_RATE * 0.4) continue;

      const slice = samples.slice(startSample, endSample);
      if (computeRMS(slice) < 0.0015) continue;

      chunks.push({
        index: chunks.length,
        startSec: t,
        endSec,
        audio: normalizeSpeech(slice),
      });
    }
  };

  // Prioritize from current playback position onward first, then earlier segments
  createChunksForRange(startOffset, totalSec);
  if (startOffset > 0) {
    createChunksForRange(0, startOffset);
  }

  return chunks;
}

function computeRMS(buf: Float32Array): number {
  let sum = 0;
  const step = 4;
  let count = 0;
  for (let i = 0; i < buf.length; i += step) {
    const v = buf[i];
    sum += v * v;
    count++;
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
}

function normalizeSpeech(buf: Float32Array): Float32Array {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  if (peak <= 0.01 || peak >= 0.45) return buf;
  const gain = Math.min(6.0, 0.65 / peak);
  const out = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    out[i] = Math.max(-1, Math.min(1, buf[i] * gain));
  }
  return out;
}
