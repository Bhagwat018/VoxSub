const INDEPENDENT_VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "i", "उ": "u", "ऊ": "oo",
  "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o",
};

const MATRAS: Record<string, string> = {
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u",
  "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o",
  "ॅ": "e",
};

const CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h",
  "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "d", "ढ़": "dh", "फ़": "f",
  "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f",
};

const DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
  "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

const HALANT = "्";
const NUKTA = "़";
const ANUSVARA = "ं";
const CHANDRABINDU = "ँ";
const VISARGA = "ः";

const COMMON_LOANWORDS: Array<[RegExp, string]> = [
  [/आईपीओ/g, "IPO"],
  [/एआई/g, "AI"],
  [/5जी|५जी/g, "5G"],
  [/डेटा/g, "data"],
  [/सेंटर/g, "center"],
  [/कंप्यूटिंग/g, "computing"],
  [/कंपनी/g, "company"],
  [/ब्रांड/g, "brand"],
  [/मार्केट/g, "market"],
  [/स्टॉक/g, "stock"],
  [/शेयर/g, "share"],
  [/इकोसिस्टम/g, "ecosystem"],
  [/टेक/g, "tech"],
];

/**
 * Converts Devanagari Hindi text into natural, easy-to-read Roman Hinglish.
 * Preserves existing Latin words, acronyms, numbers, and punctuation.
 */
export function devanagariToHinglish(input: string): string {
  if (!input) return "";
  let normalized = input;
  for (const [pattern, replacement] of COMMON_LOANWORDS) {
    normalized = normalized.replace(pattern, replacement);
  }
  const chars = Array.from(normalized);
  let out = "";
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];

    if (ch === "।") {
      out += ".";
      i++;
      continue;
    }

    if (DIGITS[ch]) {
      out += DIGITS[ch];
      i++;
      continue;
    }

    if (INDEPENDENT_VOWELS[ch]) {
      out += INDEPENDENT_VOWELS[ch];
      i++;
      continue;
    }

    let base = ch;
    let step = 1;
    if (i + 1 < chars.length && chars[i + 1] === NUKTA && CONSONANTS[ch + NUKTA]) {
      base = ch + NUKTA;
      step = 2;
    }

    if (CONSONANTS[base]) {
      const next = chars[i + step];
      if (next === HALANT) {
        out += CONSONANTS[base];
        i += step + 1;
      } else if (next && MATRAS[next]) {
        out += CONSONANTS[base] + MATRAS[next];
        i += step + 1;
      } else {
        const isWordEnd =
          !next ||
          (!CONSONANTS[next] && !MATRAS[next] && next !== ANUSVARA && next !== CHANDRABINDU && next !== VISARGA);
        out += CONSONANTS[base] + (isWordEnd ? "" : "a");
        i += step;
      }
      continue;
    }

    if (ch === ANUSVARA || ch === CHANDRABINDU) {
      const next = chars[i + 1];
      const useM = next === "प" || next === "फ" || next === "ब" || next === "भ" || next === "म";
      out += useM ? "m" : "n";
      i++;
      continue;
    }

    if (ch === VISARGA) {
      out += "h";
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out.replace(/\s+/g, " ").trim();
}
