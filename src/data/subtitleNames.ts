import type { Track } from "../contract/models.ts";
import { interfaceLanguageFirst, knownLanguage, languageName, numberLabels, sortSubtitles, subtitlePurposes, type TrackMarks } from "../player/labels.ts";
import { words } from "../words.ts";
import { cleanName } from "./untrusted.ts";

// How subtitle tracks are named and listed, the same on the title page and in the player. A track's own title is never
// shown: it is read only for the words here. The language code and the track's own flags are used before it.

// What tells tracks of one language apart, in the order the brackets give it.
interface Variants {
  readonly spoken?: string;
  readonly written?: string;
  readonly region?: string;
}

const dimensions = ["spoken", "written", "region"] as const;

const regionClues: Readonly<Record<string, readonly string[]>> = {
  ES: ["castilian", "castellano", "spain"],
  "419": ["latin american", "latino", "latin america", "latam"],
  BR: ["brazilian", "brazil"],
  PT: ["portugal"],
  CA: ["canadian", "canada"],
  FR: ["parisian", "france"],
  US: ["united states"],
  GB: ["united kingdom"],
};
const chineseRegionClues: Readonly<Record<string, readonly string[]>> = { HK: ["hong kong"], TW: ["taiwan"] };
// "European" names a place only on these languages.
const europeanRegions: Readonly<Record<string, string>> = { es: "ES", pt: "PT" };

const spokenForms = { cantonese: words["tracks.formCantonese"], mandarin: words["tracks.formMandarin"] };
const writtenForms = { simplified: words["tracks.formSimplified"], traditional: words["tracks.formTraditional"] };
const scriptForms: Readonly<Record<string, () => string>> = { Hans: writtenForms.simplified, Hant: writtenForms.traditional };
// Language codes that are themselves a spoken form of Chinese, which their label then always says.
const spokenCodes: Readonly<Record<string, () => string>> = { yue: spokenForms.cantonese, cmn: spokenForms.mandarin };

const regions = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
// The long names of Hong Kong and Macao add their status; the short style has the plain names, but shortens other places too.
const shortRegions = new Intl.DisplayNames("en", { type: "region", style: "short", fallback: "none" });
const scripts = new Intl.DisplayNames("en", { type: "script", fallback: "none" });

function regionName(region: string | undefined): string | undefined {
  // The platform names ZZ "Unknown Region".
  if (region === undefined || region === "ZZ") return undefined;
  return (region === "HK" || region === "MO" ? shortRegions : regions).of(region);
}

function scriptName(script: string | undefined): string | undefined {
  if (script === undefined || script === "Zzzz") return undefined;
  return scriptForms[script]?.() ?? scripts.of(script);
}

// Nothing for a language with no name, whose code or title then says nothing about a variant of it.
function localeOf(code: string | null): Intl.Locale | undefined {
  if (!code || knownLanguage(code) === undefined) return undefined;
  try {
    return new Intl.Locale(code);
  } catch {
    return undefined;
  }
}

function spokenByCode({ language }: Track): string | undefined {
  return spokenCodes[language?.split("-")[0]?.toLowerCase() ?? ""]?.();
}

function codeVariants(track: Track): Variants {
  const locale = localeOf(track.language);
  if (!locale) return {};
  return { spoken: spokenByCode(track), written: scriptName(locale.script), region: regionName(locale.region) };
}

// A title's words between spaces, so a clue is found only as whole words.
function titleWords(title: string | null): string {
  return ` ${cleanName(title ?? "").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).join(" ")} `;
}

function says(text: string, ...clues: readonly string[]): boolean {
  return clues.some((clue) => text.includes(` ${clue} `));
}

// A title naming two places names neither.
function titleRegion(text: string, language: string): string | undefined {
  const clues = language === "zh" ? { ...regionClues, ...chineseRegionClues } : regionClues;
  const found = new Set(Object.entries(clues).filter(([, phrases]) => says(text, ...phrases)).map(([region]) => region));
  const european = europeanRegions[language];
  if (european && says(text, "european")) found.add(european);
  return found.size === 1 ? [...found][0] : undefined;
}

function titleForm(text: string, forms: Readonly<Record<string, () => string>>): string | undefined {
  const found = Object.keys(forms).filter((form) => says(text, form));
  return found.length === 1 ? forms[found[0] ?? ""]?.() : undefined;
}

function variantsOf(track: Track): Variants {
  const fromCode = codeVariants(track);
  const locale = localeOf(track.language);
  if (!locale) return fromCode;
  const text = titleWords(track.title);
  const chinese = locale.language === "zh" || fromCode.spoken !== undefined;
  const language = chinese ? "zh" : locale.language;
  return {
    spoken: fromCode.spoken ?? (chinese ? titleForm(text, spokenForms) : undefined),
    written: fromCode.written ?? (chinese ? titleForm(text, writtenForms) : undefined),
    region: fromCode.region ?? regionName(titleRegion(text, language)),
  };
}

// Signs and foreign words: the file's mark, the server's reading of the title, or a title saying forced and not denying it.
export function isSigns({ forced, signsAndSongs, title }: Track): boolean {
  const text = titleWords(title);
  return forced || signsAndSongs === true || (says(text, "forced") && !says(text, "non forced", "not forced"));
}

function marksOf(track: Track): TrackMarks {
  const { title, audioDescription, hearingImpaired, commentary } = track;
  const text = titleWords(title);
  return {
    forced: isSigns(track),
    audioDescription,
    forDeaf: hearingImpaired || says(text, "sdh", "cc", "hi"),
    commentary: commentary || says(text, "commentary"),
  };
}

// "Spanish (Spain)": each variant shows only where the tracks of its language differ in it, one without it included,
// except a spoken form in the languages given as always saying it.
function qualifiedNames(languages: readonly string[], variants: readonly Variants[], sayingSpoken: readonly string[] = []): string[] {
  return languages.map((language, index) => {
    const alike = variants.filter((_, other) => languages[other] === language);
    const shown = dimensions.flatMap((dimension) => {
      const value = variants[index]?.[dimension];
      const differ = new Set(alike.map((one) => one[dimension])).size > 1;
      const said = differ || (dimension === "spoken" && sayingSpoken.includes(language));
      return said && value !== undefined ? [value] : [];
    });
    return shown.length === 0 ? language : words["tracks.withVariant"]({ language, variant: shown.join(", ") });
  });
}

// Rows sort by the name the language codes and flags alone give: a title changes a label, never which row comes first.
export function inSubtitleOrder<T extends { readonly track: Track }>(entries: readonly T[], interfaceCode: string | undefined): T[] {
  const flags = ({ track }: T): TrackMarks => ({ forced: track.forced, audioDescription: track.audioDescription, forDeaf: track.hearingImpaired });
  // Of one language and purpose, text comes first; a text copy stays with the pictures it was read from.
  const drawn = ({ track }: T) => Number(!track.text || track.derivedFrom !== undefined);
  const textFirst = [...entries].sort((first, second) => drawn(first) - drawn(second));
  const names = qualifiedNames(textFirst.map(({ track }) => languageName(track.language)), textFirst.map(({ track }) => codeVariants(track)));
  const sorted = sortSubtitles(textFirst, flags, names);
  return interfaceLanguageFirst(sorted, (entry) => entry.track.language, interfaceCode);
}

// Everything that could tell two tracks apart; a text copy by the track it was read from, too.
function identity(track: Track, source: Track | undefined): string {
  return JSON.stringify([
    track.language?.toLowerCase(), track.codec, cleanName(track.title ?? ""), track.default, track.forced, track.hearingImpaired,
    track.audioDescription, track.commentary, track.beside, track.text, track.image, track.derivedFrom !== undefined,
    source && identity(source, undefined),
  ]);
}

export interface SubtitleRow {
  // The first of them is listed; the rest read the same in every way.
  readonly tracks: readonly [Track, ...Track[]];
  readonly name: string;
}

export function subtitleRows(tracks: readonly Track[], interfaceCode: string | undefined): SubtitleRow[] {
  const sourceOf = (track: Track) => tracks.find((other) => other.id === track.derivedFrom);
  const twins = new Map<string, [Track, ...Track[]]>();
  for (const track of tracks) {
    const key = identity(track, sourceOf(track));
    const alike = twins.get(key);
    if (alike) alike.push(track);
    else twins.set(key, [track]);
  }
  const rows = [...twins.values()].map((alike) => ({ tracks: alike, track: alike[0] }));

  // A text copy reads as the picture track it was read from.
  const read = rows.map(({ track }) => sourceOf(track) ?? track);
  // A code of its own for a spoken form of Chinese reads as Chinese.
  const bare = read.map((track) => languageName(spokenByCode(track) ? "zho" : track.language));
  const languages = qualifiedNames(bare, read.map(variantsOf), bare.filter((_, index) => read[index] && spokenByCode(read[index])));
  const named = rows.map((row, index) => ({ ...row, name: subtitlePurposes(languages[index] ?? "", marksOf(read[index] ?? row.track)) }));

  const ordered = inSubtitleOrder(named, interfaceCode);
  // The tracks read are numbered first, so a copy takes its original's number; then copies alike are numbered.
  const originals = ordered.filter(({ track }) => track.derivedFrom === undefined);
  const numbered = numberLabels(originals.map((row) => row.name));
  const labels = numberLabels(ordered.map((row) => {
    if (row.track.derivedFrom === undefined) return numbered[originals.indexOf(row)] ?? row.name;
    const original = originals.findIndex((other) => other.tracks.some((track) => track.id === row.track.derivedFrom));
    return words["tracks.textCopy"]({ name: numbered[original] ?? row.name });
  }));
  return ordered.map((row, index) => ({ tracks: row.tracks, name: labels[index] ?? row.name }));
}
