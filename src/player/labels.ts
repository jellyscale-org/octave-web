import { words } from "../words.ts";

const names = new Intl.DisplayNames("en", { type: "language", fallback: "none" });
const collator = new Intl.Collator("en", { sensitivity: "accent" });

function nameOf(code: string | undefined | null): string | undefined {
  if (!code || code.toLowerCase() === "und") return undefined;
  try {
    return names.of(code);
  } catch {
    return undefined;
  }
}

function named(code: string | undefined | null): string {
  return nameOf(code) ?? words["tracks.undetermined"]();
}

// The plain language in the app's language, without a region or a script the file gave; none where it isn't known.
export function knownLanguage(code: string | undefined | null): string | undefined {
  return nameOf(code?.split("-")[0]);
}

export function languageName(code: string | undefined | null): string {
  return named(code?.split("-")[0]);
}

// A region or script names a track only where another track of the same language carries a different one.
export function languageNames(codes: readonly (string | undefined | null)[]): string[] {
  const bases = codes.map((code) => code?.split("-")[0]?.toLowerCase());
  const tags = new Map<string, Set<string>>();
  codes.forEach((code, index) => {
    const base = bases[index];
    if (!base || base === "und" || !code) return;
    const group = tags.get(base) ?? new Set<string>();
    group.add(code.toLowerCase());
    tags.set(base, group);
  });
  return codes.map((code, index) => {
    const base = bases[index];
    if (base && base !== "und" && (tags.get(base)?.size ?? 0) > 1) return named(code);
    return named(base);
  });
}

// Sort by the words a viewer reads; equal names keep the order the server sent.
export function sortByLabel<T>(items: readonly T[], label: (item: T) => string): T[] {
  return [...items].sort((first, second) => collator.compare(label(first), label(second)));
}

// The platform interface's language, as the browser gives it as a BCP 47 tag.
export function interfaceLanguage(): string | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.language;
}

// Browser language tags and the contract's ISO 639-3 track codes share this canonical primary language.
export function primaryLanguage(code: string | null | undefined): string | undefined {
  if (!code) return undefined;
  try {
    const language = new Intl.Locale(code).language;
    return language === "und" ? undefined : language;
  } catch {
    return undefined;
  }
}

// Items whose language matches the interface language come first; each group keeps its order.
export function interfaceLanguageFirst<T>(
  items: readonly T[],
  languageOf: (item: T) => string | null | undefined,
  interfaceCode = interfaceLanguage(),
): T[] {
  const wanted = primaryLanguage(interfaceCode);
  if (!wanted) return [...items];
  const matching: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    const group = primaryLanguage(languageOf(item)) === wanted ? matching : rest;
    group.push(item);
  }
  if (matching.length === 0) return [...items];
  return [...matching, ...rest];
}

export interface TrackMarks {
  readonly language?: string;
  readonly forced?: boolean;
  readonly forDeaf?: boolean;
  readonly audioDescription?: boolean;
  readonly commentary?: boolean;
}

export interface TrackPurposes {
  readonly original?: boolean;
  readonly audioDescription?: boolean;
  readonly forHardOfHearing?: boolean;
  readonly commentary?: boolean;
}

// A sound track's marks add to its name in the design's order: original and audio description come before its
// audience, and commentary comes last.
export function withPurposes(language: string, purposes: TrackPurposes): string {
  let label = language;
  if (purposes.original) label = words["tracks.original"]({ name: label });
  if (purposes.audioDescription) label = words["tracks.audioDescription"]({ language: label });
  if (purposes.forHardOfHearing) label = words["tracks.forHardOfHearing"]({ language: label });
  if (purposes.commentary) label = words["tracks.commentary"]({ language: label });
  return label;
}

// A subtitle's purposes all follow one middle dot, joined by commas with the first capitalized: "English · Signs &
// foreign, deaf & hard of hearing".
export function subtitlePurposes(language: string, marks: TrackMarks): string {
  const purposes = [
    marks.forced ? words["tracks.purposeForced"]() : undefined,
    marks.audioDescription ? words["tracks.purposeAudioDescription"]() : undefined,
    marks.forDeaf ? words["tracks.purposeForDeaf"]() : undefined,
    marks.commentary ? words["tracks.purposeCommentary"]() : undefined,
  ].filter((purpose) => purpose !== undefined);
  const list = purposes.join(", ");
  if (list === "") return language;
  return words["tracks.subtitlePurposes"]({ language, purposes: list.charAt(0).toUpperCase() + list.slice(1) });
}

// Within a language a plain subtitle comes first, then forced, then for the deaf, then both, whatever the words say.
function purposeRank(marks: TrackMarks): number {
  return (marks.forced ? 1 : 0) + (marks.forDeaf ? 2 : 0) + (marks.audioDescription ? 4 : 0);
}

// Languages in alphabetical order, each language's subtitles by purpose; equal ones keep the order the server sent.
export function sortSubtitles<T>(
  items: readonly T[],
  marksOf: (item: T) => TrackMarks,
  languages = languageNames(items.map((item) => marksOf(item).language)),
): T[] {
  const marks = items.map(marksOf);
  const ranked = items.map((item, index) => ({ item, language: languages[index] ?? "", rank: purposeRank(marks[index] ?? {}) }));
  ranked.sort((first, second) => collator.compare(first.language, second.language) || first.rank - second.rank);
  return ranked.map((entry) => entry.item);
}

export function composeLabels(marks: readonly TrackMarks[]): string[] {
  const languages = languageNames(marks.map((mark) => mark.language));
  return marks.map((mark, index) => {
    const language = languages[index] ?? words["tracks.undetermined"]();
    return subtitlePurposes(language, mark);
  });
}

// Number alike names in the order they are shown, never by the order the server sent.
export function numberLabels(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : words["tracks.numbered"]({ name, number: count });
  });
}

export function trackLabel(marks: TrackMarks): string {
  return trackLabels([marks])[0] ?? words["tracks.undetermined"]();
}

// One name per track, so the sheet and a browser's own caption menu agree.
export function trackLabels(marks: readonly TrackMarks[]): string[] {
  return numberLabels(composeLabels(marks));
}

export interface MarkedChoice {
  readonly id: string;
  readonly marks: TrackMarks;
}

// Subtitle choices in label order, the interface's language first; the id still names the track the engine must play.
export function sortedChoices(choices: readonly MarkedChoice[], interfaceCode = interfaceLanguage()): { id: string; label: string }[] {
  const names = composeLabels(choices.map((choice) => choice.marks));
  const entries = choices.map((choice, index) => ({ id: choice.id, marks: choice.marks, name: names[index] ?? trackLabel(choice.marks) }));
  const sorted = sortSubtitles(entries, (entry) => entry.marks);
  const ordered = interfaceLanguageFirst(sorted, (entry) => entry.marks.language, interfaceCode);
  const labels = numberLabels(ordered.map((entry) => entry.name));
  return ordered.map((entry, index) => ({ id: entry.id, label: labels[index] ?? entry.name }));
}
