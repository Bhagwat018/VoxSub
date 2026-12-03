import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Captions,
  Cpu,
  Download,
  FileText,
  Film,
  Languages,
  Play,
  ShieldCheck,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { buildAudioChunks, extractAudio16k } from "./lib/audio";
import { exportSRT, exportVTT, formatTimeShort, getCueText, parseSubtitleFile } from "./lib/srt";
import {
  DisplayMode,
  ModelLoadProgress,
  SourceLanguage,
  SubtitleCue,
  WhisperModelChoice,
  WorkerResponse,
} from "./types";

export function App() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(0);

  const [displayMode, setDisplayMode] = useState<DisplayMode>("hinglish");
  const [modelChoice, setModelChoice] = useState<WhisperModelChoice>("onnx-community/whisper-tiny");
  const [sourceLang, setSourceLang] = useState<SourceLanguage>("en");
  const [fontSize, setFontSize] = useState<number>(22);
  const [voiceOverEnabled, setVoiceOverEnabled] = useState<boolean>(false);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>("Drop any local video (.mp4, .mkv, .webm) to start");
  const [backend, setBackend] = useState<"webgpu" | "wasm" | null>(null);
  const [modelProgress, setModelProgress] = useState<ModelLoadProgress | null>(null);
  const [chunkProgress, setChunkProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [dragOver, setDragOver] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const activeJobRef = useRef<string | null>(null);
  const lastSpokenCueIdRef = useRef<string | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const worker = new Worker(new URL("./workers/ai.worker.ts", import.meta.url), {
      type: "module",
    });

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === "backend") {
        setBackend(msg.device);
        return;
      }
      if (msg.type === "model-progress") {
        setModelProgress(msg.payload);
        return;
      }
      if ("jobId" in msg && msg.jobId !== activeJobRef.current) return;

      if (msg.type === "status") {
        setStatusText(msg.message);
      } else if (msg.type === "cues") {
        setModelProgress(null);
        setChunkProgress({ done: msg.completedChunks, total: msg.totalChunks });
        setCues((prev) => {
          const merged = [...prev, ...msg.cues];
          merged.sort((a, b) => a.start - b.start);
          return merged;
        });
      } else if (msg.type === "done") {
        setIsProcessing(false);
        setModelProgress(null);
        setStatusText("Ready — Subtitles complete!");
      } else if (msg.type === "error") {
        setIsProcessing(false);
        setModelProgress(null);
        setStatusText(`Error: ${msg.error}`);
      }
    };

    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const activeCue = useMemo(() => {
    return cues.find((c) => currentTime >= c.start && currentTime <= c.end) ?? null;
  }, [cues, currentTime]);

  // Optional browser Hindi speech synthesis synced to active cue
  useEffect(() => {
    const vid = videoRef.current;
    if (!voiceOverEnabled || !activeCue || !("speechSynthesis" in window)) {
      if (vid && vid.volume < 0.9) vid.volume = 1.0;
      return;
    }
    if (lastSpokenCueIdRef.current === activeCue.id) return;
    lastSpokenCueIdRef.current = activeCue.id;

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(activeCue.hindi || activeCue.hinglish);
    utter.lang = "hi-IN";
    utter.rate = 1.08;

    if (vid) vid.volume = 0.22;
    utter.onend = () => {
      if (videoRef.current) videoRef.current.volume = 1.0;
    };
    utter.onerror = () => {
      if (videoRef.current) videoRef.current.volume = 1.0;
    };
    window.speechSynthesis.speak(utter);
  }, [activeCue, voiceOverEnabled]);

  const cancelCurrentJob = useCallback(() => {
    if (activeJobRef.current && workerRef.current) {
      workerRef.current.postMessage({ type: "cancel", jobId: activeJobRef.current });
    }
    activeJobRef.current = null;
    setIsProcessing(false);
    setStatusText("Stopped");
  }, []);

  const handleVideoSelected = useCallback(
    (file: File) => {
      cancelCurrentJob();
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const url = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoUrl(url);
      setCues([]);
      setChunkProgress({ done: 0, total: 0 });
      setStatusText(`Loaded "${file.name}". Click "Generate Subtitles" or drop an .srt file.`);
    },
    [cancelCurrentJob, videoUrl]
  );

  const startLiveAI = useCallback(async () => {
    if (!videoFile || !workerRef.current) return;
    cancelCurrentJob();

    const jobId = `job-${Date.now()}`;
    activeJobRef.current = jobId;
    setIsProcessing(true);
    setCues([]);
    setChunkProgress({ done: 0, total: 0 });

    try {
      const { samples } = await extractAudio16k(videoFile, (msg) => setStatusText(msg));
      if (activeJobRef.current !== jobId) return;

      const startAt = videoRef.current?.currentTime ?? 0;
      const chunks = buildAudioChunks(samples, startAt);
      if (chunks.length === 0) {
        setIsProcessing(false);
        setStatusText("No spoken audio detected in this file.");
        return;
      }

      setChunkProgress({ done: 0, total: chunks.length });
      workerRef.current.postMessage({
        type: "process-chunks",
        jobId,
        model: modelChoice,
        sourceLang,
        chunks,
      });
    } catch (err) {
      setIsProcessing(false);
      setStatusText(
        `Could not decode audio in browser (${err instanceof Error ? err.message : String(err)}). Try MP4/WebM or drop an .srt subtitle file.`
      );
    }
  }, [videoFile, modelChoice, sourceLang, cancelCurrentJob]);

  const handleSubtitleFile = useCallback(
    async (file: File) => {
      if (!workerRef.current) return;
      cancelCurrentJob();
      const raw = await file.text();
      const parsed = parseSubtitleFile(raw);
      if (parsed.length === 0) {
        setStatusText("No valid subtitle cues found in that .srt/.vtt file.");
        return;
      }

      const jobId = `srt-${Date.now()}`;
      activeJobRef.current = jobId;
      setIsProcessing(true);
      setCues([]);
      setChunkProgress({ done: 0, total: parsed.length });

      workerRef.current.postMessage({
        type: "translate-cues",
        jobId,
        sourceLang,
        cues: parsed,
      });
    },
    [cancelCurrentJob, sourceLang]
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const files = Array.from(e.dataTransfer.files);
      for (const f of files) {
        const lower = f.name.toLowerCase();
        if (lower.endsWith(".srt") || lower.endsWith(".vtt")) {
          void handleSubtitleFile(f);
        } else if (f.type.startsWith("video/") || /\.(mp4|mkv|webm|mov|m4v)$/i.test(lower)) {
          handleVideoSelected(f);
        }
      }
    },
    [handleSubtitleFile, handleVideoSelected]
  );

  const downloadFile = (format: "srt" | "vtt") => {
    if (cues.length === 0) return;
    const content = format === "srt" ? exportSRT(cues, displayMode) : exportVTT(cues, displayMode);
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const baseName = videoFile ? videoFile.name.replace(/\.[^.]+$/, "") : "voxsub";
    a.href = url;
    a.download = `${baseName}.${displayMode}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const progressPercent =
    chunkProgress.total > 0 ? Math.round((chunkProgress.done / chunkProgress.total) * 100) : 0;

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Captions size={20} />
          </div>
          <div>
            <h1>VoxSub</h1>
            <p>Local Browser AI Video Subtitles — English / Japanese → Hindi & Hinglish</p>
          </div>
        </div>

        <div className="badges">
          <span className="pill green">
            <ShieldCheck size={14} /> 100% Private (No Upload)
          </span>
          <span className="pill accent">
            <Cpu size={14} /> {backend ? backend.toUpperCase() : "WebGPU / WASM Ready"}
          </span>
        </div>
      </header>

      <section className="controls-bar">
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*,.mkv,.mp4,.webm,.mov"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleVideoSelected(f);
          }}
        />
        <input
          ref={srtInputRef}
          type="file"
          accept=".srt,.vtt"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleSubtitleFile(f);
          }}
        />

        <button className="secondary" onClick={() => videoInputRef.current?.click()}>
          <Upload size={15} /> Open Video
        </button>

        <button className="secondary" onClick={() => srtInputRef.current?.click()}>
          <FileText size={15} /> Load .SRT / .VTT
        </button>

        <div className="control-group">
          <label>Audio:</label>
          <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value as SourceLanguage)}>
            <option value="en">English</option>
            <option value="ja">Japanese</option>
            <option value="auto">Auto-Detect</option>
          </select>
        </div>

        <div className="control-group">
          <label>Model:</label>
          <select value={modelChoice} onChange={(e) => setModelChoice(e.target.value as WhisperModelChoice)}>
            <option value="onnx-community/whisper-tiny">Whisper Tiny (Fastest)</option>
            <option value="onnx-community/whisper-base">Whisper Base (More Accurate)</option>
          </select>
        </div>

        <div className="control-group">
          <label>
            <Languages size={14} style={{ verticalAlign: "middle", marginRight: 4 }} />
            Mode:
          </label>
          <select value={displayMode} onChange={(e) => setDisplayMode(e.target.value as DisplayMode)}>
            <option value="hinglish">Hinglish (Roman)</option>
            <option value="hindi">Hindi (Devanagari)</option>
            <option value="dual">Dual (Hinglish + Original)</option>
          </select>
        </div>

        <div className="control-group">
          <label>Size:</label>
          <select value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))}>
            <option value={18}>Small</option>
            <option value={22}>Medium</option>
            <option value={28}>Large</option>
          </select>
        </div>

        <button
          className={`secondary ${voiceOverEnabled ? "active-toggle" : ""}`}
          onClick={() => {
            const next = !voiceOverEnabled;
            setVoiceOverEnabled(next);
            if (!next && "speechSynthesis" in window) {
              window.speechSynthesis.cancel();
            }
          }}
          title="Reads active Hindi subtitles aloud using your browser's Hindi voice"
        >
          {voiceOverEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          Hindi Voice {voiceOverEnabled ? "ON" : "OFF"}
        </button>

        {!isProcessing ? (
          <button className="primary" disabled={!videoFile} onClick={() => void startLiveAI()}>
            <Play size={15} /> Generate Subtitles
          </button>
        ) : (
          <button className="secondary" onClick={cancelCurrentJob}>
            <Square size={14} /> Stop
          </button>
        )}
      </section>

      <main className="main-grid">
        <div className="player-card">
          {!videoUrl ? (
            <div
              className={`dropzone ${dragOver ? "drag-over" : ""}`}
              onClick={() => videoInputRef.current?.click()}
              style={{ cursor: "pointer" }}
            >
              <Film size={44} color="#38bdf8" />
              <h2>Drop your local video here</h2>
              <p>
                Select any <code>.mp4</code>, <code>.webm</code>, <code>.mov</code>, or <code>.mkv</code> file (and optionally an <code>.srt</code> file). AI runs 100% locally inside your browser — zero uploads, zero cost.
              </p>
              <button
                className="primary"
                onClick={(e) => {
                  e.stopPropagation();
                  videoInputRef.current?.click();
                }}
              >
                <Upload size={15} /> Choose Video File
              </button>
            </div>
          ) : (
            <div className="video-stage">
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              />
              {activeCue && (
                <div className="subtitle-overlay">
                  <div className="subtitle-box" style={{ fontSize: `${fontSize}px` }}>
                    {getCueText(activeCue, displayMode)}
                  </div>
                </div>
              )}
            </div>
          )}

          {(isProcessing || progressPercent > 0) && (
            <div className="progress-bar">
              <div
                className="progress-fill"
                style={{
                  width: `${modelProgress ? modelProgress.progress : progressPercent}%`,
                }}
              />
            </div>
          )}

          <div className="status-strip">
            <span>
              {modelProgress
                ? `Downloading ${modelProgress.stage} (${modelProgress.progress}%)...`
                : statusText}
            </span>
            {chunkProgress.total > 0 && (
              <span>
                {chunkProgress.done} / {chunkProgress.total} chunks ({progressPercent}%)
              </span>
            )}
          </div>
        </div>

        <aside className="timeline-card">
          <div className="timeline-header">
            <h3>Subtitles ({cues.length})</h3>
            <div className="control-group">
              <button className="secondary" disabled={cues.length === 0} onClick={() => downloadFile("srt")}>
                <Download size={14} /> .SRT
              </button>
              <button className="secondary" disabled={cues.length === 0} onClick={() => downloadFile("vtt")}>
                <Download size={14} /> .VTT
              </button>
            </div>
          </div>

          <div className="timeline-list">
            {cues.length === 0 ? (
              <div className="empty-timeline">
                Subtitles will stream here live as each 25-second audio chunk finishes processing. Click any line to jump straight to that moment in the video.
              </div>
            ) : (
              cues.map((cue) => {
                const isActive = activeCue?.id === cue.id;
                return (
                  <button
                    key={cue.id}
                    className={`cue-item ${isActive ? "active" : ""}`}
                    onClick={() => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = cue.start;
                        void videoRef.current.play();
                      }
                    }}
                  >
                    <span className="cue-time">
                      {formatTimeShort(cue.start)} → {formatTimeShort(cue.end)}
                    </span>
                    <span className="cue-primary">{getCueText(cue, displayMode)}</span>
                    {displayMode !== "dual" && <span className="cue-secondary">{cue.original}</span>}
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
export default App;
