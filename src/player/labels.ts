import { words } from "../words.ts";

const names = new Intl.DisplayNames("en", { type: "language", fallback: "none" });
const collator = new Intl.Collator("en", { sensitivity: "accent" });

function named(code: string | undefined | null): string {
  if (!code || code.toLowerCase() === "und") return words["tracks.undetermined"]();
  try {
    return names.of(code) ?? words["tracks.undetermined"]();
  } catch {
    return words["tracks.undetermined"]();
  }
}

// The plain language in the app's language, without a region or a script the file gave.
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
}

export interface TrackPurposes {
  readonly forced?: boolean;
  readonly original?: boolean;
  readonly audioDescription?: boolean;
  readonly forDeaf?: boolean;
  readonly forHardOfHearing?: boolean;
  readonly commentary?: boolean;
}

// Every applicable mark adds to the language in the design's order: a forced subtitle's mark stays right after the
// language, a sound track's original and audio description come before its audience, and commentary comes last. A
// subtitle both forced and for the deaf has one joined mark.
export function withPurposes(language: string, purposes: TrackPurposes): string {
  let label = language;
  const forcedForDeaf = purposes.forced && purposes.forDeaf;
  if (forcedForDeaf) label = words["tracks.forcedForDeaf"]({ language: label });
  else if (purposes.forced) label = words["tracks.forced"]({ language: label });
  if (purposes.original) label = words["tracks.original"]({ name: label });
  if (purposes.audioDescription) label = words["tracks.audioDescription"]({ language: label });
  if (purposes.forDeaf && !forcedForDeaf) label = words["tracks.forDeaf"]({ language: label });
  if (purposes.forHardOfHearing) label = words["tracks.forHardOfHearing"]({ language: label });
  if (purposes.commentary) label = words["tracks.commentary"]({ language: label });
  return label;
}

export function composeLabels(marks: readonly TrackMarks[]): string[] {
  const languages = languageNames(marks.map((mark) => mark.language));
  return marks.map((mark, index) => {
    const language = languages[index] ?? words["tracks.undetermined"]();
    return withPurposes(language, { forced: mark.forced, audioDescription: mark.audioDescription, forDeaf: mark.forDeaf });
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
  const sorted = sortByLabel(entries, (entry) => entry.name);
  const ordered = interfaceLanguageFirst(sorted, (entry) => entry.marks.language, interfaceCode);
  const labels = numberLabels(ordered.map((entry) => entry.name));
  return ordered.map((entry, index) => ({ id: entry.id, label: labels[index] ?? entry.name }));
}
