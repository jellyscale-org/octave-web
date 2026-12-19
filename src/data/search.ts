import type { DisplayTitle } from "./display.ts";
import { sampleLibrary } from "./home.ts";
import { sortName } from "./browse.ts";

// The most a query may hold, in characters, as the server takes it.
export const queryLimit = 100;

// What the server is asked for: no control characters, which it refuses, no spaces at either end, and no more than
// it takes. An address can carry anything, so what it holds is cleaned the same way as what is typed.
export function cleanQuery(raw: string): string {
  const plain = raw.replace(/\p{Cc}/gu, " ").trim();
  return Array.from(plain).slice(0, queryLimit).join("").trim();
}

// A query with no letter or digit finds nothing, as the server says, so it is never sent.
export function findsNothing(query: string): boolean {
  return !/[\p{L}\p{N}]/u.test(query);
}

export function readSearchQuery(search: string): string {
  return new URLSearchParams(search).get("q") ?? "";
}

// The query the address bar holds now, which the last drawn screen can be behind: the router writes the address before
// it draws, so a key pressed in between must build on this one, not the one that older screen holds.
export function liveSearchQuery(hash: string): string {
  const question = hash.indexOf("?");
  return readSearchQuery(question < 0 ? "" : hash.slice(question));
}

export function searchAddress(query: string): string {
  if (!query) return "";
  return `?${new URLSearchParams({ q: query })}`;
}

interface SampleEntry {
  title: DisplayTitle;
  name: string;
  sortName: string;
}

const collator = new Intl.Collator();
// One list for each person whose history may show, and one with nobody's.
const sampleEntries = new Map<string | null, readonly SampleEntry[]>();

function normalize(value: string): string {
  return value.toLocaleLowerCase();
}

function entries(historyOf: string | null): readonly SampleEntry[] {
  const cached = sampleEntries.get(historyOf);
  if (cached) return cached;
  const unique = new Map<string, DisplayTitle>();
  for (const title of sampleLibrary(historyOf)) {
    if (!unique.has(title.id)) unique.set(title.id, title);
  }
  const made = [...unique.values()].map((title) => ({ title, name: normalize(title.name), sortName: normalize(sortName(title)) }));
  sampleEntries.set(historyOf, made);
  return made;
}

// The sample library has no people, so a sample build finds titles by their names alone: those whose name starts with
// the query first, then those with a word that does.
export function sampleMatches(query: string, historyOf: string | null): DisplayTitle[] {
  const needle = normalize(query);
  const matches = entries(historyOf).flatMap((entry) => {
    const titleStarts = entry.name.startsWith(needle);
    const wordStarts = entry.sortName.startsWith(needle) || entry.name.includes(` ${needle}`);
    if (!titleStarts && !wordStarts) return [];
    return [{ entry, titleStarts }];
  });
  matches.sort((first, second) => {
    if (first.titleStarts !== second.titleStarts) return first.titleStarts ? -1 : 1;
    const byTitle = collator.compare(first.entry.sortName, second.entry.sortName);
    return byTitle || collator.compare(first.entry.name, second.entry.name);
  });
  return matches.map(({ entry }) => entry.title);
}
