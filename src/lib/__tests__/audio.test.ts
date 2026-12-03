import { describe, expect, it } from "vitest";
import { buildAudioChunks } from "../audio";

describe("buildAudioChunks", () => {
  const SR = 16000;

  it("splits active audio into 25-second chunks", () => {
    const samples = new Float32Array(SR * 55);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = 0.05 * Math.sin(i * 0.1);
    }
    const chunks = buildAudioChunks(samples, 0);
    expect(chunks).toHaveLength(3);
    expect(chunks[0].startSec).toBe(0);
    expect(chunks[0].endSec).toBe(25);
    expect(chunks[1].startSec).toBe(25);
    expect(chunks[1].endSec).toBe(50);
    expect(chunks[2].startSec).toBe(50);
    expect(chunks[2].endSec).toBe(55);
  });

  it("skips pure silence chunks", () => {
    const samples = new Float32Array(SR * 50); // zeros
    // Put speech only in the 25-50s window
    for (let i = SR * 26; i < SR * 30; i++) {
      samples[i] = 0.08 * Math.sin(i * 0.1);
    }
    const chunks = buildAudioChunks(samples, 0);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].startSec).toBe(25);
    expect(chunks[0].endSec).toBe(50);
  });

  it("prioritizes chunks from startFromSec onward first", () => {
    const samples = new Float32Array(SR * 60);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = 0.05 * Math.sin(i * 0.1);
    }
    const chunks = buildAudioChunks(samples, 28);
    expect(chunks).toHaveLength(3);
    expect(chunks[0].startSec).toBe(25);
    expect(chunks[1].startSec).toBe(50);
    expect(chunks[2].startSec).toBe(0);
  });
});
