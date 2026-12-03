import { describe, expect, it } from "vitest";
import {
  exportSRT,
  exportVTT,
  formatTimeSRT,
  formatTimeShort,
  formatTimeVTT,
  getCueText,
  mergeSentenceFragments,
  parseSubtitleFile,
  shiftCueTimes,
} from "../srt";
import { SubtitleCue } from "../../types";

describe("srt utilities", () => {
  it("formats timestamps accurately", () => {
    expect(formatTimeSRT(0)).toBe("00:00:00,000");
    expect(formatTimeSRT(65.5)).toBe("00:01:05,500");
    expect(formatTimeVTT(65.5)).toBe("00:01:05.500");
    expect(formatTimeShort(3665)).toBe("1:01:05");
    expect(formatTimeShort(75)).toBe("01:15");
  });

  it("parses SRT with multi-line cues and HTML tags", () => {
    const raw = `1
00:00:01,000 --> 00:00:03,500
<i>Hello</i>
world!

2
00:00:05,000 --> 00:00:07,000
Second line
`;
    const cues = parseSubtitleFile(raw);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      id: "cue-1",
      start: 1,
      end: 3.5,
      text: "Hello world!",
    });
    expect(cues[1].start).toBe(5);
    expect(cues[1].end).toBe(7);
  });

  it("parses WebVTT format", () => {
    const vtt = `WEBVTT

00:00:02.000 --> 00:00:04.250 align:center
Welcome aboard
`;
    const cues = parseSubtitleFile(vtt);
    expect(cues).toHaveLength(1);
    expect(cues[0].start).toBe(2);
    expect(cues[0].end).toBe(4.25);
    expect(cues[0].text).toBe("Welcome aboard");
  });

  it("renders display modes and exports SRT/VTT", () => {
    const sample: SubtitleCue[] = [
      {
        id: "1",
        start: 1,
        end: 3,
        original: "Let's go!",
        hindi: "चलो चलें!",
        hinglish: "chalo chalen!",
      },
    ];
    expect(getCueText(sample[0], "hinglish")).toBe("chalo chalen!");
    expect(getCueText(sample[0], "hindi")).toBe("चलो चलें!");
    expect(getCueText(sample[0], "dual")).toBe("chalo chalen!\nLet's go!");

    const srtOut = exportSRT(sample, "hinglish");
    expect(srtOut).toContain("00:00:01,000 --> 00:00:03,000");
    expect(srtOut).toContain("chalo chalen!");

    const vttOut = exportVTT(sample, "original");
    expect(vttOut.startsWith("WEBVTT")).toBe(true);
    expect(vttOut).toContain("Let's go!");

    const shifted = shiftCueTimes(sample, 1.5);
    expect(shifted[0].start).toBe(2.5);
    expect(shifted[0].end).toBe(4.5);

    const merged = mergeSentenceFragments([
      { text: "This is", start: 0, end: 1 },
      { text: "a complete sentence.", start: 1.2, end: 2.5 },
      { text: "Next line.", start: 2.7, end: 4 },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].text).toBe("This is a complete sentence.");
    expect(merged[0].end).toBe(2.5);
  });
});
