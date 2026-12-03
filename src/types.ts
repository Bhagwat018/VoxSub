export type DisplayMode = "hinglish" | "hindi" | "dual";
export type WhisperModelChoice =
  | "onnx-community/whisper-tiny"
  | "onnx-community/whisper-base"
  | "onnx-community/whisper-small"
  | "onnx-community/whisper-large-v3-turbo";
export type SourceLanguage = "en" | "ja" | "auto";

export interface SubtitleCue {
  id: string;
  start: number; // seconds
  end: number;   // seconds
  original: string;
  hindi: string;
  hinglish: string;
}

export interface ModelLoadProgress {
  stage: "whisper" | "translator";
  file: string;
  progress: number; // 0..100
  status: string;
}

export type WorkerRequest =
  | {
      type: "process-chunks";
      jobId: string;
      model: WhisperModelChoice;
      sourceLang: SourceLanguage;
      chunks: Array<{
        index: number;
        startSec: number;
        endSec: number;
        audio: Float32Array;
      }>;
    }
  | {
      type: "translate-cues";
      jobId: string;
      sourceLang: SourceLanguage;
      cues: Array<{
        id: string;
        start: number;
        end: number;
        text: string;
      }>;
    }
  | {
      type: "cancel";
      jobId: string;
    };

export type WorkerResponse =
  | { type: "backend"; device: "webgpu" | "wasm" }
  | { type: "model-progress"; payload: ModelLoadProgress }
  | { type: "status"; jobId: string; message: string }
  | { type: "cues"; jobId: string; cues: SubtitleCue[]; completedChunks: number; totalChunks: number }
  | { type: "done"; jobId: string }
  | { type: "error"; jobId: string; error: string };
