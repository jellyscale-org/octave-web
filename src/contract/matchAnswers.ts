import { array, bool, field, numberValue, object, text, texts, wholeNumber } from "./answers.ts";
import type { CurrentMatch, FileId, MatchSuggestion, TitleMatch, TitleMatchSuggestions } from "./models.ts";

// What the server answers about the film or show a title is matched to. It is read apart from the other answers, as
// only the window that corrects a match needs it.

type Decode<Value> = (value: unknown, name: string) => Value;

function orNull<Value>(value: unknown, name: string, decode: Decode<Value>): Value | null {
  return value === null ? null : decode(value, name);
}

// A fact the server leaves out stays out.
function known<Name extends string, Value>(entry: Record<string, unknown>, name: Name, decode: Decode<Value>): { [Key in Name]?: Value } {
  const value = field(entry, name);
  if (value === undefined || value === null) return {};
  return { [name]: decode(value, name) } as { [Key in Name]?: Value };
}

// The facts a match and a suggestion both carry.
function sharedFacts(entry: Record<string, unknown>) {
  return {
    ...known(entry, "cast", texts),
    ...known(entry, "creator", text),
    ...known(entry, "description", text),
    ...known(entry, "director", text),
    ...known(entry, "originalTitle", text),
    ...known(entry, "poster", text),
  };
}

function currentMatch(value: unknown): CurrentMatch {
  const entry = object(value, "currentMatch");
  return {
    providerId: text(field(entry, "providerId"), "currentMatch.providerId"),
    ...sharedFacts(entry),
    ...known(entry, "genres", texts),
    ...known(entry, "rating", numberValue),
    ...known(entry, "runtimeMs", wholeNumber),
    ...known(entry, "studio", text),
    ...known(entry, "title", text),
    ...known(entry, "year", wholeNumber),
  };
}

function fileId(value: unknown): FileId {
  const entry = object(value, "fileId");
  return {
    clashes: bool(field(entry, "clashes"), "fileId.clashes"),
    ...known(entry, "imdbId", text),
    ...known(entry, "providerId", text),
    ...known(entry, "title", text),
    ...known(entry, "tmdbId", text),
    ...known(entry, "year", wholeNumber),
  };
}

export function decodeTitleMatch(body: unknown): TitleMatch {
  const answer = object(body, "the title's match");
  return {
    titleId: text(field(answer, "titleId"), "titleId"),
    kind: text(field(answer, "kind"), "kind"),
    name: text(field(answer, "name"), "name"),
    year: orNull(field(answer, "year"), "year", wholeNumber),
    fileName: orNull(field(answer, "fileName"), "fileName", text),
    folderName: orNull(field(answer, "folderName"), "folderName", text),
    fileCount: orNull(field(answer, "fileCount"), "fileCount", wholeNumber),
    runtimeMs: orNull(field(answer, "runtimeMs"), "runtimeMs", wholeNumber),
    providerName: text(field(answer, "providerName"), "providerName"),
    chosenByHand: bool(field(answer, "chosenByHand"), "chosenByHand"),
    matchVersion: text(field(answer, "matchVersion"), "matchVersion"),
    fileId: orNull(field(answer, "fileId"), "fileId", fileId),
    currentMatch: orNull(field(answer, "currentMatch"), "currentMatch", currentMatch),
  };
}

function suggestion(value: unknown): MatchSuggestion {
  const entry = object(value, "a suggestion");
  return {
    id: text(field(entry, "id"), "suggestion.id"),
    title: text(field(entry, "title"), "suggestion.title"),
    year: orNull(field(entry, "year"), "suggestion.year", wholeNumber),
    runtimeMs: orNull(field(entry, "runtimeMs"), "suggestion.runtimeMs", wholeNumber),
    ...sharedFacts(entry),
    ...known(entry, "seasonCount", wholeNumber),
    ...known(entry, "episodeCount", wholeNumber),
  };
}

export function decodeTitleMatchSuggestions(body: unknown): TitleMatchSuggestions {
  const answer = object(body, "the suggestions");
  return {
    titleId: text(field(answer, "titleId"), "titleId"),
    kind: text(field(answer, "kind"), "kind"),
    providerName: text(field(answer, "providerName"), "providerName"),
    query: text(field(answer, "query"), "query"),
    year: orNull(field(answer, "year"), "year", wholeNumber),
    suggestions: array(field(answer, "suggestions"), "suggestions").map(suggestion),
  };
}
