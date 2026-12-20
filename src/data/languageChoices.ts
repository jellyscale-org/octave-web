import { interfaceLanguage, interfaceLanguageFirst, languageNames, sortByLabel } from "../player/labels.ts";

// shortcut: a fixed list of the languages films come in, because the browser can name a language but not list them;
// add one here when a viewer's film needs it. A language a profile already keeps is always offered besides.
const languageCodes: readonly string[] = [
  "afr", "amh", "ara", "asm", "aze", "bel", "ben", "bos", "bul", "cat", "ces", "ceb", "cym", "dan", "deu", "ell", "eng",
  "epo", "est", "eus", "fas", "fil", "fin", "fra", "gle", "glg", "guj", "hat", "hau", "haw", "heb", "hin", "hrv", "hun",
  "hye", "ibo", "ind", "isl", "ita", "jav", "jpn", "kan", "kat", "kaz", "khm", "kor", "kur", "lao", "lat", "lav", "lit",
  "mal", "mar", "mkd", "mlt", "mon", "mri", "msa", "mya", "nep", "nld", "nor", "pan", "pol", "por", "ron", "rus", "sin",
  "slk", "slv", "snd", "som", "spa", "sqi", "srp", "sun", "swa", "swe", "tam", "tel", "tgk", "tha", "tuk", "tur", "ukr",
  "uig", "urd", "uzb", "vie", "yid", "yor", "yue", "zho", "zul",
];

export interface LanguageChoice {
  readonly code: string;
  readonly label: string;
}

function primaryLanguage(tag: string): string | undefined {
  try {
    return new Intl.Locale(tag).language;
  } catch {
    return undefined;
  }
}

// The track code for the interface language, where subtitles start; English where the list has none for it.
export function startLanguage(interfaceTag = interfaceLanguage()): string {
  const wanted = interfaceTag === undefined ? undefined : primaryLanguage(interfaceTag);
  return languageCodes.find((code) => primaryLanguage(code) === wanted) ?? "eng";
}

// The interface language first, then every language A to Z, each named as a viewer reads it. `kept` are the codes the
// profile already holds, which may carry a script or region the list does not.
export function languageChoices(kept: readonly (string | null)[], interfaceTag = interfaceLanguage()): LanguageChoice[] {
  const extra = kept.filter((code): code is string => code !== null && !languageCodes.includes(code));
  const codes = [...languageCodes, ...new Set(extra)];
  const labels = languageNames(codes);
  const named = codes.map((code, index) => ({ code, label: labels[index] ?? code }));
  return interfaceLanguageFirst(sortByLabel(named, (choice) => choice.label), (choice) => choice.code, interfaceTag);
}
