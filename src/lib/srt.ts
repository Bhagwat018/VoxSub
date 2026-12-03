import { DisplayMode, SubtitleCue } from "../types";
import { devanagariToHinglish } from "./hinglish";

function parseTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":");
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(cleaned) || 0;
}

export function formatTimeSRT(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function formatTimeVTT(sec: number): string {
  return formatTimeSRT(sec).replace(",", ".");
}

export function formatTimeShort(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function parseSubtitleFile(content: string): Array<{ id: string; start: number; end: number; text: string }> {
  const normalized = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const cues: Array<{ id: string; start: number; end: number; text: string }> = [];

  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (lines[0].startsWith("WEBVTT")) continue;

    const tsIdx = lines.findIndex((l) => l.includes("-->"));
    if (tsIdx === -1) continue;

    const [startRaw, endRaw] = lines[tsIdx].split("-->");
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp((endRaw ?? "").trim().split(/\s+/)[0] ?? "");
    const text = lines
      .slice(tsIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();

    if (text && end > start) {
      cues.push({
        id: `cue-${cues.length + 1}`,
        start,
        end,
        text,
      });
    }
  }

  return cues;
}

export function getCueText(cue: SubtitleCue, mode: DisplayMode): string {
  const hindi = cue.hindi || cue.original;
  const hinglish = cue.hinglish || devanagariToHinglish(hindi);
  if (mode === "hindi") return hindi;
  if (mode === "hinglish") return hinglish;
  return `${hinglish}\n${cue.original}`;
}

export function shiftCueTimes(cues: SubtitleCue[], offsetSec: number): SubtitleCue[] {
  if (offsetSec === 0) return cues;
  return cues.map((cue) => ({
    ...cue,
    start: Math.max(0, cue.start + offsetSec),
    end: Math.max(0.2, cue.end + offsetSec),
  }));
}

export interface RawSegment {
  text: string;
  start: number;
  end: number;
}

/**
 * Merges short Whisper fragments into complete sentences (up to ~14 words or >1.0s gap)
 * so NLLB-200 translates full grammatical context instead of broken half-clauses.
 */
export function mergeSentenceFragments(segments: RawSegment[]): RawSegment[] {
  if (segments.length === 0) return [];
  const merged: RawSegment[] = [];

  for (const seg of segments) {
    const clean = seg.text.trim();
    if (!clean) continue;

    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push({ text: clean, start: seg.start, end: seg.end });
      continue;
    }

    const prevEndsSentence = /[.!?।]$/.test(prev.text);
    const gap = seg.start - prev.end;
    const combinedWords = (prev.text + " " + clean).split(/\s+/).length;

    if (!prevEndsSentence && gap <= 1.0 && combinedWords <= 14) {
      prev.text = `${prev.text} ${clean}`;
      prev.end = Math.max(prev.end, seg.end);
    } else {
      merged.push({ text: clean, start: seg.start, end: seg.end });
    }
  }

  return merged;
}

export function exportSRT(cues: SubtitleCue[], mode: DisplayMode | "original"): string {
  return cues
    .map((cue, idx) => {
      const text = mode === "original" ? cue.original : getCueText(cue, mode);
      return `${idx + 1}\n${formatTimeSRT(cue.start)} --> ${formatTimeSRT(cue.end)}\n${text}\n`;
    })
    .join("\n");
}

export function exportVTT(cues: SubtitleCue[], mode: DisplayMode | "original"): string {
  const body = cues
    .map((cue) => {
      const text = mode === "original" ? cue.original : getCueText(cue, mode);
      return `${formatTimeVTT(cue.start)} --> ${formatTimeVTT(cue.end)}\n${text}\n`;
    })
    .join("\n");
  return `WEBVTT\n\n${body}`;
}
