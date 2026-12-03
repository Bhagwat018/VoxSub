import { describe, expect, it } from "vitest";
import { devanagariToHinglish } from "../hinglish";

describe("devanagariToHinglish", () => {
  it("handles empty strings", () => {
    expect(devanagariToHinglish("")).toBe("");
  });

  it("transliterates basic Hindi words and sentences", () => {
    expect(devanagariToHinglish("नमस्ते दुनिया।")).toBe("namaste duniyaa.");
    expect(devanagariToHinglish("मैं राजा बनूँगा।")).toBe("main raajaa banoongaa.");
  });

  it("handles nukta consonants and digits", () => {
    expect(devanagariToHinglish("ज़रूरी फ़ोन १२३")).toBe("zarooree fon 123");
  });

  it("preserves mixed English words and punctuation", () => {
    expect(devanagariToHinglish("यह Pirate King है!")).toBe("yah Pirate King hai!");
  });

  it("handles anusvara before labials vs non-labials", () => {
    expect(devanagariToHinglish("संभव और संत")).toBe("sambhav aur sant");
  });
});
