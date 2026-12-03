import { describe, expect, it } from "vitest";
import { devanagariToHinglish } from "../hinglish";

describe("devanagariToHinglish", () => {
  it("handles empty strings", () => {
    expect(devanagariToHinglish("")).toBe("");
  });

  it("transliterates Hindi into clean readable Hinglish", () => {
    expect(devanagariToHinglish("नमस्ते दुनिया।")).toBe("namaste duniya.");
    expect(devanagariToHinglish("मैं राजा बनूँगा।")).toBe("main raja banunga.");
  });

  it("handles nukta consonants and digits", () => {
    expect(devanagariToHinglish("ज़रूरी फ़ोन १२३")).toBe("zaruri fon 123");
  });

  it("preserves mixed English words and punctuation", () => {
    expect(devanagariToHinglish("यह Pirate King है!")).toBe("yah Pirate King hai!");
  });

  it("handles anusvara before labials vs non-labials", () => {
    expect(devanagariToHinglish("संभव और संत")).toBe("sambhav aur sant");
  });
});
