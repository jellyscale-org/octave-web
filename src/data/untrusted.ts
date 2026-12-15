// Words the server or another person sends: cleaned, and isolated so their direction never reorders the words
// around them.

// Controls and direction overrides would let a name reorder or hide the words around it.
const unsafeCharacters = /[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu;

export function cleanName(name: string): string {
  // Line breaks and tabs become spaces first, so the words they separate stay apart.
  return name.replace(/\s+/g, " ").replace(unsafeCharacters, "").replace(/ {2,}/g, " ").trim();
}

// A name keeps its own direction without reordering the words around it.
export function isolate(name: string): string {
  return `⁨${name}⁩`;
}

// Cleaned and isolated; nothing for words that clean to nothing.
export function untrusted(text: string | null | undefined): string | undefined {
  const cleaned = cleanName(text ?? "");
  return cleaned === "" ? undefined : isolate(cleaned);
}

// The server-name rule, which a device's name follows too: cleaned, without invisible spaces, and at most
// 32 characters, else cut within 30 at a word with an ellipsis. Null when nothing readable is left.
const sentenceLimit = 32;
const cutWithin = 30;
const invisibleSpaces = /[\u200B\u2060\uFEFF]/gu;

export function shortName(text: string | null | undefined): string | null {
  const cleaned = cleanName((text ?? "").normalize("NFC").replace(invisibleSpaces, ""));
  if (!/[\p{L}\p{N}]/u.test(cleaned)) return null;
  const characters = Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(cleaned), (part) => part.segment);
  if (characters.length <= sentenceLimit) return cleaned;
  const start = characters.slice(0, cutWithin).join("");
  const lastSpace = start.lastIndexOf(" ");
  const cut = lastSpace > 0 ? start.slice(0, lastSpace) : start;
  return `${cut.trimEnd()}…`;
}
