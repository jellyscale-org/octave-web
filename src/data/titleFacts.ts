import type { FilmDetails, ShowDetails } from "../contract/answers.ts";
import { cleanName } from "./untrusted.ts";

// The facts a server may add to a title from TMDB, each optional. Only a show has a creator.
export type EnrichedFacts = Partial<Pick<FilmDetails, "description" | "genres" | "director" | "cast" | "studio"> & Pick<ShowDetails, "creator">>;

// What a title page shows of them: cleaned text only, anything absent, empty or out of range left out.
export interface TitleFacts {
  genres: string[];
  description?: string;
  director?: string;
  creator?: string;
  cast: string[];
  studio?: string;
}

// The contract lists up to ten cast names; a longer list is cut there.
const mostCast = 10;

// Invisible spaces and soft hyphens would break a word where none may break, or stand in for a blank.
const invisible = /[\u00AD\u200B\u2060\uFEFF]/gu;

// Enriched text cleaned, or none when nothing readable is left.
export function cleanedFact(text: string | null | undefined): string | undefined {
  const plain = cleanName((text ?? "").replace(invisible, ""));
  return /[\p{L}\p{N}]/u.test(plain) ? plain : undefined;
}

function cleanedList(texts: readonly string[] | null | undefined): string[] {
  return (texts ?? []).flatMap((text) => cleanedFact(text) ?? []);
}

export function titleFacts(facts: { [Key in keyof EnrichedFacts]: EnrichedFacts[Key] | null }): TitleFacts {
  const creator = cleanedFact(facts.creator);
  return {
    genres: cleanedList(facts.genres),
    description: cleanedFact(facts.description),
    director: cleanedFact(facts.director),
    ...(creator && { creator }),
    cast: cleanedList(facts.cast).slice(0, mostCast),
    studio: cleanedFact(facts.studio),
  };
}

// Whether the page shows any of them, and so names where they come from.
export function showsFacts(facts: TitleFacts): boolean {
  const { genres, description, director, creator, cast, studio } = facts;
  return Boolean(description || director || creator || studio) || genres.length > 0 || cast.length > 0;
}

function firstLetter(word: string): string {
  return word.match(/\p{L}/u)?.[0] ?? "";
}

// A person's initials for their quiet disc: the first letters of their first and last words, "ML" for "Mara Lindqvist".
export function initials(name: string): string {
  const words = name.split(" ").map(firstLetter).filter(Boolean);
  if (words.length < 2) return (words[0] ?? "").toLocaleUpperCase();
  return `${words[0]}${words.at(-1)}`.toLocaleUpperCase();
}
