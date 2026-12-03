import { env, pipeline } from "@huggingface/transformers";
import { devanagariToHinglish } from "../lib/hinglish";
import { mergeSentenceFragments } from "../lib/srt";
import {
  ModelLoadProgress,
  SourceLanguage,
  SubtitleCue,
  WhisperModelChoice,
  WorkerRequest,
  WorkerResponse,
} from "../types";

env.allowLocalModels = false;

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{
  text?: string;
  chunks?: Array<{ text: string; timestamp: [number, number | null] }>;
}>;

type TranslationPipeline = (
  text: string | string[],
  options?: Record<string, unknown>
) => Promise<Array<{ translation_text: string }> | { translation_text: string }>;

let activeDevice: "webgpu" | "wasm" | null = null;
let loadedWhisperModel: WhisperModelChoice | null = null;
let asrPipe: AsrPipeline | null = null;
let translatorPipe: TranslationPipeline | null = null;
const cancelledJobs = new Set<string>();

function post(msg: WorkerResponse) {
  self.postMessage(msg);
}

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  if (activeDevice) return activeDevice;
  try {
    const nav = navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } };
    if (nav.gpu?.requestAdapter) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        activeDevice = "webgpu";
        post({ type: "backend", device: "webgpu" });
        return "webgpu";
      }
    }
  } catch {
    // Fallback to WASM
  }
  activeDevice = "wasm";
  post({ type: "backend", device: "wasm" });
  return "wasm";
}

function makeProgressCallback(stage: ModelLoadProgress["stage"]) {
  return (info: { file?: string; progress?: number; status?: string }) => {
    post({
      type: "model-progress",
      payload: {
        stage,
        file: info.file ?? stage,
        progress: typeof info.progress === "number" ? Math.round(info.progress) : 0,
        status: info.status ?? "loading",
      },
    });
  };
}

async function getASR(model: WhisperModelChoice): Promise<AsrPipeline> {
  if (asrPipe && loadedWhisperModel === model) return asrPipe;

  const device = await detectDevice();
  const progress_callback = makeProgressCallback("whisper");

  try {
    const p = await pipeline("automatic-speech-recognition", model, {
      device,
      dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      progress_callback,
    });
    asrPipe = p as unknown as AsrPipeline;
    loadedWhisperModel = model;
    return asrPipe;
  } catch {
    // Automatic fallback to WASM if WebGPU fails on user's GPU driver
    activeDevice = "wasm";
    post({ type: "backend", device: "wasm" });
    const p = await pipeline("automatic-speech-recognition", model, {
      device: "wasm",
      dtype: "q8",
      progress_callback,
    });
    asrPipe = p as unknown as AsrPipeline;
    loadedWhisperModel = model;
    return asrPipe;
  }
}

async function getTranslator(): Promise<TranslationPipeline> {
  if (translatorPipe) return translatorPipe;
  const progress_callback = makeProgressCallback("translator");
  const p = await pipeline("translation", "Xenova/nllb-200-distilled-600M", {
    dtype: "q8",
    progress_callback,
  });
  translatorPipe = p as unknown as TranslationPipeline;
  return translatorPipe;
}

async function translateBatch(
  texts: string[],
  srcLang: "eng_Latn" | "jpn_Jpan"
): Promise<string[]> {
  if (texts.length === 0) return [];
  const translator = await getTranslator();
  const results: string[] = [];

  for (const text of texts) {
    const trimmed = text.trim();
    if (!trimmed) {
      results.push("");
      continue;
    }
    const out = await translator(trimmed, {
      src_lang: srcLang,
      tgt_lang: "hin_Deva",
      max_new_tokens: 180,
    });
    const first = Array.isArray(out) ? out[0] : out;
    results.push((first?.translation_text ?? trimmed).trim());
  }
  return results;
}

function nllbLang(sourceLang: SourceLanguage): "eng_Latn" | "jpn_Jpan" {
  return sourceLang === "ja" ? "jpn_Jpan" : "eng_Latn";
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;

  if (req.type === "cancel") {
    cancelledJobs.add(req.jobId);
    return;
  }

  if (req.type === "translate-cues") {
    const { jobId, cues, sourceLang } = req;
    try {
      post({ type: "status", jobId, message: "Loading Hindi translation model..." });
      const srcCode = nllbLang(sourceLang);
      const batchSize = 8;

      for (let i = 0; i < cues.length; i += batchSize) {
        if (cancelledJobs.has(jobId)) return;
        const slice = cues.slice(i, i + batchSize);
        post({
          type: "status",
          jobId,
          message: `Translating subtitles (${Math.min(i + slice.length, cues.length)}/${cues.length})...`,
        });
        const hindiList = await translateBatch(
          slice.map((c) => c.text),
          srcCode
        );
        if (cancelledJobs.has(jobId)) return;

        const outCues: SubtitleCue[] = slice.map((c, idx) => {
          const hindi = hindiList[idx] || c.text;
          return {
            id: c.id,
            start: c.start,
            end: c.end,
            original: c.text,
            hindi,
            hinglish: devanagariToHinglish(hindi),
          };
        });

        post({
          type: "cues",
          jobId,
          cues: outCues,
          completedChunks: Math.min(i + slice.length, cues.length),
          totalChunks: cues.length,
        });
      }
      post({ type: "done", jobId });
    } catch (err) {
      post({ type: "error", jobId, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.type === "process-chunks") {
    const { jobId, model, sourceLang, chunks } = req;
    try {
      post({ type: "status", jobId, message: "Loading Whisper AI model in browser..." });
      const asr = await getASR(model);
      if (cancelledJobs.has(jobId)) return;

      post({ type: "status", jobId, message: "Loading Hindi translator in browser..." });
      await getTranslator();
      if (cancelledJobs.has(jobId)) return;

      for (let i = 0; i < chunks.length; i++) {
        if (cancelledJobs.has(jobId)) return;
        const chunk = chunks[i];
        post({
          type: "status",
          jobId,
          message: `Processing audio chunk ${i + 1} of ${chunks.length}...`,
        });

        const asrOptions: Record<string, unknown> = {
          return_timestamps: true,
          chunk_length_s: 25,
          stride_length_s: 5,
          no_repeat_ngram_size: 3,
          task: sourceLang === "ja" ? "translate" : "transcribe",
        };
        if (sourceLang !== "auto") {
          asrOptions.language = sourceLang;
        }

        const result = await asr(chunk.audio, asrOptions);
        if (cancelledJobs.has(jobId)) return;

        const rawChunks =
          result.chunks && result.chunks.length > 0
            ? result.chunks
            : result.text?.trim()
              ? [{ text: result.text.trim(), timestamp: [0, chunk.endSec - chunk.startSec] as [number, number] }]
              : [];

        const validRaw = mergeSentenceFragments(
          rawChunks
            .map((c) => {
              const relStart = c.timestamp?.[0] ?? 0;
              const relEnd = c.timestamp?.[1] ?? Math.min(chunk.endSec - chunk.startSec, relStart + 4);
              const cleanText = c.text.trim();
              return {
                text: cleanText,
                start: chunk.startSec + relStart,
                end: chunk.startSec + Math.max(relEnd, relStart + 0.8),
              };
            })
            .filter((c) => c.text.length > 0 && !/^\[.*\]$/.test(c.text))
        );

        if (validRaw.length > 0) {
          const hindiList = await translateBatch(
            validRaw.map((c) => c.text),
            "eng_Latn"
          );
          if (cancelledJobs.has(jobId)) return;

          const outCues: SubtitleCue[] = validRaw.map((c, idx) => {
            const hindi = hindiList[idx] || c.text;
            return {
              id: `${chunk.index}-${idx}-${Math.round(c.start * 100)}`,
              start: c.start,
              end: c.end,
              original: c.text,
              hindi,
              hinglish: devanagariToHinglish(hindi),
            };
          });

          post({
            type: "cues",
            jobId,
            cues: outCues,
            completedChunks: i + 1,
            totalChunks: chunks.length,
          });
        } else {
          post({
            type: "cues",
            jobId,
            cues: [],
            completedChunks: i + 1,
            totalChunks: chunks.length,
          });
        }
      }

      post({ type: "done", jobId });
    } catch (err) {
      post({ type: "error", jobId, error: err instanceof Error ? err.message : String(err) });
    }
  }
};
