import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Captions,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { exportVTT, formatTimeShort, getCueText } from "../lib/srt";
import { DisplayMode, SubtitleCue } from "../types";

interface CinemaPlayerProps {
  videoUrl: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cues: SubtitleCue[];
  activeCue: SubtitleCue | null;
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  syncOffset: number;
  onSyncOffsetChange: (offset: number) => void;
  captionsVisible: boolean;
  onCaptionsVisibleChange: (v: boolean) => void;
  onTimeUpdate: (time: number) => void;
}

export function CinemaPlayer({
  videoUrl,
  videoRef,
  cues,
  activeCue,
  displayMode,
  onDisplayModeChange,
  fontSize,
  onFontSizeChange,
  syncOffset,
  onSyncOffsetChange,
  captionsVisible,
  onCaptionsVisibleChange,
  onTimeUpdate,
}: CinemaPlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isPip, setIsPip] = useState(false);

  // Build WebVTT blob URL for Picture-in-Picture native track support
  const vttUrl = useMemo(() => {
    if (cues.length === 0) return "";
    const vtt = exportVTT(cues, displayMode);
    return URL.createObjectURL(new Blob([vtt], { type: "text/vtt;charset=utf-8" }));
  }, [cues, displayMode]);

  useEffect(() => {
    return () => {
      if (vttUrl) URL.revokeObjectURL(vttUrl);
    };
  }, [vttUrl]);

  // Show native VTT track only during Picture-in-Picture (styled overlay handles normal + fullscreen)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || vid.textTracks.length === 0) return;
    vid.textTracks[0].mode = isPip && captionsVisible ? "showing" : "hidden";
  }, [isPip, captionsVisible, vttUrl, videoRef]);

  const scheduleHideControls = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !settingsOpen) {
        setControlsVisible(false);
      }
    }, 2600);
  }, [settingsOpen, videoRef]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play();
    } else {
      vid.pause();
    }
    scheduleHideControls();
  }, [scheduleHideControls, videoRef]);

  const seekBy = useCallback(
    (delta: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      vid.currentTime = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + delta));
      scheduleHideControls();
    },
    [scheduleHideControls, videoRef]
  );

  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (!document.fullscreenElement) {
      void stage.requestFullscreen();
    } else {
      void document.exitFullscreen();
    }
  }, []);

  const togglePip = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    } else {
      await vid.requestPictureInPicture();
    }
  }, [videoRef]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === stageRef.current);
      setControlsVisible(true);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const onEnterPip = () => setIsPip(true);
    const onLeavePip = () => setIsPip(false);
    vid.addEventListener("enterpictureinpicture", onEnterPip);
    vid.addEventListener("leavepictureinpicture", onLeavePip);
    return () => {
      vid.removeEventListener("enterpictureinpicture", onEnterPip);
      vid.removeEventListener("leavepictureinpicture", onLeavePip);
    };
  }, [videoRef]);

  // Global keyboard shortcuts (Space, F, C, M, Left/Right)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        onCaptionsVisibleChange(!captionsVisible);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        const vid = videoRef.current;
        if (vid) {
          vid.muted = !vid.muted;
          setIsMuted(vid.muted);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBy(5);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [captionsVisible, onCaptionsVisibleChange, seekBy, toggleFullscreen, togglePlay, videoRef]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={stageRef}
      className={`cinema-stage ${isFullscreen ? "is-fullscreen" : ""} ${!controlsVisible ? "hide-cursor" : ""}`}
      onMouseMove={scheduleHideControls}
      onMouseLeave={() => {
        if (isPlaying && !settingsOpen) setControlsVisible(false);
      }}
    >
      <video
        ref={videoRef}
        src={videoUrl}
        playsInline
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onPlay={() => {
          setIsPlaying(true);
          scheduleHideControls();
        }}
        onPause={() => {
          setIsPlaying(false);
          setControlsVisible(true);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          onTimeUpdate(t);
        }}
      >
        {vttUrl && <track kind="subtitles" srcLang="hi" label="VoxSub" src={vttUrl} default />}
      </video>

      {/* Styled Subtitle Overlay — renders inside both normal AND Fullscreen! */}
      {captionsVisible && activeCue && (
        <div className={`cinema-subtitle-wrap ${controlsVisible ? "raised" : ""}`}>
          <div className="cinema-subtitle-box" style={{ fontSize: `${isFullscreen ? fontSize + 6 : fontSize}px` }}>
            {getCueText(activeCue, displayMode)}
          </div>
        </div>
      )}

      {/* In-player CC & Speed Settings Popover */}
      {settingsOpen && (
        <div className="cc-popover" onClick={(e) => e.stopPropagation()}>
          <div className="cc-row">
            <span>Script</span>
            <div className="seg-group">
              {(["hinglish", "hindi", "dual"] as DisplayMode[]).map((m) => (
                <button
                  key={m}
                  className={displayMode === m ? "seg active" : "seg"}
                  onClick={() => onDisplayModeChange(m)}
                >
                  {m === "hinglish" ? "Hinglish" : m === "hindi" ? "Hindi" : "Dual"}
                </button>
              ))}
            </div>
          </div>

          <div className="cc-row">
            <span>Text Size</span>
            <div className="seg-group">
              {[
                { label: "S", val: 18 },
                { label: "M", val: 22 },
                { label: "L", val: 28 },
              ].map((opt) => (
                <button
                  key={opt.label}
                  className={fontSize === opt.val ? "seg active" : "seg"}
                  onClick={() => onFontSizeChange(opt.val)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cc-row">
            <span>Sync Offset</span>
            <div className="seg-group">
              <button className="seg" onClick={() => onSyncOffsetChange(Number((syncOffset - 0.2).toFixed(1)))}>
                -0.2s
              </button>
              <span className="sync-val">{syncOffset >= 0 ? `+${syncOffset.toFixed(1)}s` : `${syncOffset.toFixed(1)}s`}</span>
              <button className="seg" onClick={() => onSyncOffsetChange(Number((syncOffset + 0.2).toFixed(1)))}>
                +0.2s
              </button>
            </div>
          </div>

          <div className="cc-row">
            <span>Speed</span>
            <div className="seg-group">
              {[0.75, 1, 1.25, 1.5].map((spd) => (
                <button
                  key={spd}
                  className={playbackRate === spd ? "seg active" : "seg"}
                  onClick={() => {
                    setPlaybackRate(spd);
                    if (videoRef.current) videoRef.current.playbackRate = spd;
                  }}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Custom Cinema Control Bar */}
      <div className={`cinema-controls ${controlsVisible ? "visible" : ""}`}>
        <div
          className="seek-track"
          onClick={(e) => {
            const vid = videoRef.current;
            if (!vid || !duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            vid.currentTime = ratio * duration;
          }}
        >
          <div className="seek-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="ctrl-row">
          <div className="ctrl-left">
            <button className="icon-btn" onClick={togglePlay} title="Play / Pause (Space)">
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button className="icon-btn" onClick={() => seekBy(-5)} title="Back 5s (←)">
              <RotateCcw size={16} />
            </button>
            <button className="icon-btn" onClick={() => seekBy(5)} title="Forward 5s (→)">
              <RotateCw size={16} />
            </button>

            <button
              className="icon-btn"
              onClick={() => {
                const vid = videoRef.current;
                if (!vid) return;
                vid.muted = !vid.muted;
                setIsMuted(vid.muted);
              }}
              title="Mute (M)"
            >
              {isMuted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <input
              className="vol-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                setIsMuted(v === 0);
                if (videoRef.current) {
                  videoRef.current.volume = v;
                  videoRef.current.muted = v === 0;
                }
              }}
            />
            <span className="time-readout">
              {formatTimeShort(currentTime)} / {formatTimeShort(duration)}
            </span>
          </div>

          <div className="ctrl-right">
            <button
              className={`icon-btn ${captionsVisible ? "is-on" : ""}`}
              onClick={() => onCaptionsVisibleChange(!captionsVisible)}
              title="Toggle Subtitles (C)"
            >
              <Captions size={18} />
            </button>
            <button
              className={`icon-btn ${settingsOpen ? "is-on" : ""}`}
              onClick={() => setSettingsOpen((s) => !s)}
              title="Subtitle & Speed Settings"
            >
              <Settings2 size={17} />
            </button>
            {document.pictureInPictureEnabled && (
              <button className="icon-btn" onClick={() => void togglePip()} title="Picture in Picture">
                <PictureInPicture2 size={17} />
              </button>
            )}
            <button className="icon-btn" onClick={toggleFullscreen} title="Fullscreen (F)">
              {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
