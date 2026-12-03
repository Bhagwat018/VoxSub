import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Captions,
  Download,
  FileText,
  Film,
  Languages,
  Play,
  Search,
  ShieldCheck,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { CinemaPlayer } from "./components/CinemaPlayer";
import { buildAudioChunks, extractAudio16k } from "./lib/audio";
import { devanagariToHinglish } from "./lib/hinglish";
import { exportSRT, exportVTT, formatTimeShort, getCueText, parseSubtitleFile, shiftCueTimes } from "./lib/srt";
import {
  DisplayMode,
  ModelLoadProgress,
  SourceLanguage,
  SubtitleCue,
  WhisperModelChoice,
  WorkerResponse,
} from "./types";

type RightTab = "focus" | "transcript";

export function App() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(0);

  const [displayMode, setDisplayMode] = useState<DisplayMode>(() => {
    const saved = localStorage.getItem("voxsub_mode");
    return saved === "hindi" || saved === "dual" ? saved : "hinglish";
  });
  const [modelChoice, setModelChoice] = useState<WhisperModelChoice>("onnx-community/whisper-small");
  const [sourceLang, setSourceLang] = useState<SourceLanguage>("en");
  const [fontSize, setFontSize] = useState<number>(() => Number(localStorage.getItem("voxsub_size")) || 22);
  const [syncOffset, setSyncOffset] = useState<number>(0);
  const [captionsVisible, setCaptionsVisible] = useState<boolean>(true);
  const [voiceOverEnabled, setVoiceOverEnabled] = useState<boolean>(false);

  const [rightTab, setRightTab] = useState<RightTab>("focus");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>("Open any local video (.mp4, .mkv, .webm) to begin");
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
    localStorage.setItem("voxsub_mode", displayMode);
  }, [displayMode]);

  useEffect(() => {
    localStorage.setItem("voxsub_size", String(fontSize));
  }, [fontSize]);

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
        setStatusText("Ready — Subtitles synced");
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

  const syncedCues = useMemo(() => shiftCueTimes(cues, syncOffset), [cues, syncOffset]);

  const activeCue = useMemo(() => {
    return syncedCues.find((c) => currentTime >= c.start && currentTime <= c.end) ?? null;
  }, [syncedCues, currentTime]);

  const filteredCues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return syncedCues;
    return syncedCues.filter(
      (c) =>
        c.original.toLowerCase().includes(q) ||
        c.hinglish.toLowerCase().includes(q) ||
        c.hindi.toLowerCase().includes(q)
    );
  }, [syncedCues, searchQuery]);

  // Browser Hindi speech synthesis synced to active cue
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
      setSyncOffset(0);
      setChunkProgress({ done: 0, total: 0 });
      setStatusText(`Loaded "${file.name}". Click Generate Subtitles or load an .srt file.`);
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
        `Could not decode audio (${err instanceof Error ? err.message : String(err)}). Try MP4/WebM or drop an .srt file.`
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

  const updateCueText = (id: string, newText: string) => {
    setCues((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (displayMode === "hindi") {
          return { ...c, hindi: newText, hinglish: devanagariToHinglish(newText) };
        }
        return { ...c, hinglish: newText };
      })
    );
  };

  const downloadFile = (format: "srt" | "vtt") => {
    if (syncedCues.length === 0) return;
    const content = format === "srt" ? exportSRT(syncedCues, displayMode) : exportVTT(syncedCues, displayMode);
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
      className="studio-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <header className="studio-header">
        <div className="brand-lockup">
          <div className="brand-mark">
            <Captions size={18} />
          </div>
          <div>
            <h1>VoxSub</h1>
            <p>Private Cinema Subtitle & Hindi Dub Studio</p>
          </div>
        </div>

        <div className="header-actions">
          <span className="meta-tag">
            <ShieldCheck size={13} /> Local Only
          </span>
          <span className="meta-tag">{backend ? backend.toUpperCase() : "WebGPU"}</span>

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

          <button className="btn-ghost" onClick={() => videoInputRef.current?.click()}>
            <Upload size={14} /> Open Video
          </button>
          <button className="btn-ghost" onClick={() => srtInputRef.current?.click()}>
            <FileText size={14} /> Load .SRT
          </button>
        </div>
      </header>

      <section className="toolbar">
        <div className="toolbar-left">
          <div className="field">
            <label>Audio</label>
            <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value as SourceLanguage)}>
              <option value="en">English</option>
              <option value="ja">Japanese</option>
              <option value="auto">Auto</option>
            </select>
          </div>

          <div className="field">
            <label>Whisper</label>
            <select value={modelChoice} onChange={(e) => setModelChoice(e.target.value as WhisperModelChoice)}>
              <option value="onnx-community/whisper-tiny">Tiny (Fastest)</option>
              <option value="onnx-community/whisper-base">Base (Fast)</option>
              <option value="onnx-community/whisper-small">Small (Recommended)</option>
              <option value="onnx-community/whisper-large-v3-turbo">Large v3 Turbo (Best Accuracy)</option>
            </select>
          </div>

          <div className="field">
            <label>
              <Languages size={13} /> Output
            </label>
            <select value={displayMode} onChange={(e) => setDisplayMode(e.target.value as DisplayMode)}>
              <option value="hinglish">Hinglish (Roman)</option>
              <option value="hindi">Hindi (Devanagari)</option>
              <option value="dual">Dual</option>
            </select>
          </div>

          <button
            className={`btn-ghost ${voiceOverEnabled ? "is-active" : ""}`}
            onClick={() => {
              const next = !voiceOverEnabled;
              setVoiceOverEnabled(next);
              if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
            }}
          >
            {voiceOverEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            Hindi Voice {voiceOverEnabled ? "ON" : "OFF"}
          </button>
        </div>

        <div className="toolbar-right">
          {!isProcessing ? (
            <button className="btn-accent" disabled={!videoFile} onClick={() => void startLiveAI()}>
              <Play size={14} /> Generate Subtitles
            </button>
          ) : (
            <button className="btn-danger" onClick={cancelCurrentJob}>
              <Square size={13} /> Stop
            </button>
          )}
        </div>
      </section>

      <main className="workspace-grid">
        <section className="stage-panel">
          {!videoUrl ? (
            <div
              className={`empty-stage ${dragOver ? "drag-over" : ""}`}
              onClick={() => videoInputRef.current?.click()}
            >
              <div className="empty-icon">
                <Film size={28} />
              </div>
              <h2>Drop a local video to watch with Hindi or Hinglish subtitles</h2>
              <p>
                Supports <code>.mp4</code>, <code>.webm</code>, <code>.mov</code>, <code>.mkv</code> and <code>.srt/.vtt</code>. Everything runs locally in your browser — press <strong>F</strong> for fullscreen with live subtitles.
              </p>
              <button
                className="btn-accent"
                onClick={(e) => {
                  e.stopPropagation();
                  videoInputRef.current?.click();
                }}
              >
                <Upload size={14} /> Choose Video File
              </button>
            </div>
          ) : (
            <CinemaPlayer
              videoUrl={videoUrl}
              videoRef={videoRef}
              cues={syncedCues}
              activeCue={activeCue}
              displayMode={displayMode}
              onDisplayModeChange={setDisplayMode}
              fontSize={fontSize}
              onFontSizeChange={setFontSize}
              syncOffset={syncOffset}
              onSyncOffsetChange={setSyncOffset}
              captionsVisible={captionsVisible}
              onCaptionsVisibleChange={setCaptionsVisible}
              onTimeUpdate={setCurrentTime}
            />
          )}

          {(isProcessing || progressPercent > 0) && (
            <div className="thin-progress">
              <div
                className="thin-progress-fill"
                style={{ width: `${modelProgress ? modelProgress.progress : progressPercent}%` }}
              />
            </div>
          )}

          <div className="stage-footer">
            <span>
              {modelProgress
                ? `Downloading ${modelProgress.stage} (${modelProgress.progress}%)...`
                : statusText}
            </span>
            <span className="shortcut-hint">
              {chunkProgress.total > 0
                ? `${chunkProgress.done}/${chunkProgress.total} chunks (${progressPercent}%)`
                : "Space: Play • F: Fullscreen • C: Captions • ←/→: Seek"}
            </span>
          </div>
        </section>

        <aside className="side-panel">
          <div className="side-header">
            <div className="tab-pills">
              <button
                className={rightTab === "focus" ? "tab active" : "tab"}
                onClick={() => setRightTab("focus")}
              >
                Live Focus
              </button>
              <button
                className={rightTab === "transcript" ? "tab active" : "tab"}
                onClick={() => setRightTab("transcript")}
              >
                Transcript ({syncedCues.length})
              </button>
            </div>

            <div className="export-btns">
              <button className="btn-mini" disabled={syncedCues.length === 0} onClick={() => downloadFile("srt")}>
                <Download size={12} /> .SRT
              </button>
              <button className="btn-mini" disabled={syncedCues.length === 0} onClick={() => downloadFile("vtt")}>
                <Download size={12} /> .VTT
              </button>
            </div>
          </div>

          {rightTab === "focus" ? (
            <div className="focus-pane">
              {activeCue ? (
                <div className="focus-card">
                  <span className="focus-time">
                    {formatTimeShort(activeCue.start)} → {formatTimeShort(activeCue.end)}
                  </span>
                  <div className="focus-main">{getCueText(activeCue, displayMode)}</div>
                  {displayMode !== "dual" && <div className="focus-sub">{activeCue.original}</div>}
                </div>
              ) : (
                <div className="focus-idle">
                  {syncedCues.length === 0
                    ? "Current spoken sentence will appear here as the video plays."
                    : "Listening for next dialogue..."}
                </div>
              )}
            </div>
          ) : (
            <div className="transcript-pane">
              <div className="search-box">
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Search dialogue..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="cue-scroll">
                {filteredCues.length === 0 ? (
                  <div className="focus-idle">No matching subtitle lines.</div>
                ) : (
                  filteredCues.map((cue) => {
                    const isActive = activeCue?.id === cue.id;
                    return (
                      <div key={cue.id} className={`transcript-row ${isActive ? "active" : ""}`}>
                        <button
                          className="row-seek"
                          onClick={() => {
                            if (videoRef.current) {
                              videoRef.current.currentTime = cue.start;
                              void videoRef.current.play();
                            }
                          }}
                        >
                          {formatTimeShort(cue.start)}
                        </button>
                        <div className="row-content">
                          <input
                            className="row-edit"
                            value={displayMode === "hindi" ? cue.hindi : cue.hinglish}
                            onChange={(e) => updateCueText(cue.id, e.target.value)}
                          />
                          <div className="row-orig">{cue.original}</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}

export default App;
