import type { CurrentMatch, FileId, MatchSuggestion, TitleMatch } from "../contract/models.ts";
import { durationWord } from "../data/display.ts";
import { cleanedFact } from "../data/titleFacts.ts";
import { isolate, untrusted } from "../data/untrusted.ts";
import { words } from "../words.ts";

// The words a film or show is told apart by: what the match in use and a suggestion both say. A fact that isn't known
// has no words.

export type Kind = "film" | "show";

export interface EntryFacts {
  title?: string;
  originalTitle?: string;
  year?: number | null;
  runtimeMs?: number | null;
  seasonCount?: number;
  episodeCount?: number;
  director?: string;
  creator?: string;
  cast?: readonly string[];
}

const minute = 60_000;
// A file runs about as long as its film: a little more or less is the same film.
const closeEnough = 2 * minute;
const castShown = 3;

export function runningTime(milliseconds: number | null | undefined): string | undefined {
  if (!milliseconds) return undefined;
  return durationWord(Math.max(1, Math.round(milliseconds / minute)));
}

export function seasonsAndEpisodes(seasons: number | undefined, episodes: number | undefined): string | undefined {
  const seasonWords = seasons === undefined ? undefined : words["format.seasonCount"]({ count: seasons });
  const episodeWords = episodes === undefined ? undefined : words["format.episodeCount"]({ count: episodes });
  if (seasonWords === undefined || episodeWords === undefined) return seasonWords ?? episodeWords;
  return words["match.seasonsAndEpisodes"]({ seasons: seasonWords, episodes: episodeWords });
}

// A show's running time is one episode's, which tells no show from another, so only its size is said.
export function extent(kind: Kind, facts: EntryFacts): string | undefined {
  return kind === "film" ? runningTime(facts.runtimeMs) : seasonsAndEpisodes(facts.seasonCount, facts.episodeCount);
}

export function runsAsLong(facts: EntryFacts, fileRuntimeMs: number | null): boolean {
  if (!facts.runtimeMs || !fileRuntimeMs) return false;
  return Math.abs(facts.runtimeMs - fileRuntimeMs) <= closeEnough;
}

// The original title, where it isn't the title again.
export function otherTitle(facts: EntryFacts): string | undefined {
  const original = cleanedFact(facts.originalTitle);
  return original === cleanedFact(facts.title) ? undefined : original;
}

// Who made it and who is in it, each on a line of its own.
export function peopleLines(facts: EntryFacts): string[] {
  const director = cleanedFact(facts.director);
  const creator = cleanedFact(facts.creator);
  const cast = (facts.cast ?? []).flatMap((name) => cleanedFact(name) ?? []).slice(0, castShown);
  return [
    ...(director ? [words["match.directedBy"]({ names: director })] : []),
    ...(creator ? [words["match.createdBy"]({ names: creator })] : []),
    ...(cast.length > 0 ? [words["match.with"]({ names: cast.join(", ") })] : []),
  ];
}

// "Harbour Lights (2021)", kept apart from the sentence around it; nothing without a title.
export function nameInSentence(title: string | undefined, year: number | null | undefined): string | undefined {
  const name = cleanedFact(title);
  if (name === undefined) return undefined;
  return isolate(year ? words["match.titleAndYear"]({ title: name, year: String(year) }) : name);
}

// The film or show the ID in the file's name is for, where that is another than this one.
export function otherFileId(match: TitleMatch, providerId: string): FileId | undefined {
  const named = match.fileId ?? undefined;
  return named?.providerId === undefined || named.providerId === providerId ? undefined : named;
}

// A match made before the server kept these facts takes them from the suggestion that is the same film or show.
export function knownFacts(current: CurrentMatch, suggested: readonly MatchSuggestion[]): EntryFacts {
  const same = suggested.find(({ id }) => id === current.providerId);
  return {
    ...current,
    title: current.title ?? same?.title,
    year: current.year ?? same?.year,
    runtimeMs: current.runtimeMs ?? same?.runtimeMs,
    seasonCount: same?.seasonCount,
    episodeCount: same?.episodeCount,
  };
}

// What the title is made of on disk: the film's file, or the show's folder.
export function onDisk(kind: Kind, match: TitleMatch): string | undefined {
  const names = kind === "film" ? [match.fileName, match.folderName] : [match.folderName, match.fileName];
  const name = untrusted(names.find((candidate) => candidate !== null));
  const others = (match.fileCount ?? 1) - 1;
  if (name === undefined || kind === "show" || others < 1) return name;
  return words["match.files"]({ name, count: String(others) });
}
