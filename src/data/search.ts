import type { DisplayTitle } from "./display.ts";
import { placeKey } from "./display.ts";
import { sampleLibrary } from "./home.ts";
import { sortName, watchControlsOffered } from "./browse.ts";
import type { ViewerValue } from "./viewer.tsx";

// The bar carries a search button on every screen, so search is one press away everywhere. The field in the bar and the
// "/" shortcut show only on the search screen itself until the field is offered on every screen.
export const searchOffered = false;

export type SearchKind = "all" | "films" | "shows";

export interface SearchState {
  query: string;
  kind: SearchKind;
  notWatched: boolean;
}

interface SearchEntry {
  title: DisplayTitle;
  name: string;
  sortName: string;
}

const collator = new Intl.Collator();
// One list for each person whose history may show, and one with nobody's.
const cachedEntries = new Map<string | null, readonly SearchEntry[]>();
let rememberedNotWatched = false;

function normalize(value: string): string {
  return value.toLocaleLowerCase();
}

function entries(historyOf: string | null): readonly SearchEntry[] {
  const cached = cachedEntries.get(historyOf);
  if (cached) return cached;
  const unique = new Map<string, DisplayTitle>();
  for (const title of sampleLibrary(historyOf)) {
    if (!unique.has(title.id)) unique.set(title.id, title);
  }
  const made = [...unique.values()].map((title) => {
    const name = normalize(title.name);
    const sorted = normalize(sortName(title));
    return { title, name, sortName: sorted };
  });
  cachedEntries.set(historyOf, made);
  return made;
}

export function searchableTitles(historyOf: string | null): readonly DisplayTitle[] {
  return entries(historyOf).map((entry) => entry.title);
}

export function searchTitles(query: string, historyOf: string | null): DisplayTitle[] {
  const needle = normalize(query.trim());
  if (!needle) return [];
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

export function canFilterUnwatched(historyOf: string | null): boolean {
  return entries(historyOf).some((entry) => entry.title.watched !== undefined);
}

export function filterSearchTitles(
  titles: readonly DisplayTitle[],
  state: Pick<SearchState, "kind" | "notWatched">,
  viewer: ViewerValue,
): DisplayTitle[] {
  const filterWatched = watchControlsOffered && state.notWatched && canFilterUnwatched(viewer.historyOf);
  return titles.filter((title) => {
    if (state.kind === "films" && title.kind !== "film") return false;
    if (state.kind === "shows" && title.kind !== "show") return false;
    if (!filterWatched) return true;
    return !viewer.isWatched(placeKey(title), title.watched);
  });
}

export function lastSearchNotWatched(): boolean {
  return rememberedNotWatched;
}

export function rememberSearchNotWatched(notWatched: boolean): void {
  rememberedNotWatched = notWatched;
}

export function readSearchState(search: string): SearchState {
  const params = new URLSearchParams(search);
  const requestedKind = params.get("kind");
  const kind: SearchKind = requestedKind === "films" || requestedKind === "shows" ? requestedKind : "all";
  return {
    query: params.get("q") ?? "",
    kind,
    notWatched: params.get("filter") === "not-watched",
  };
}

// The state the address bar holds now, which the last drawn screen can be behind: the router writes the address before
// it draws, so a press made in between must change this state, not the one that older screen holds.
export function liveSearchState(hash: string): SearchState {
  const question = hash.indexOf("?");
  return readSearchState(question < 0 ? "" : hash.slice(question));
}

export function searchAddress(state: SearchState): string {
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.kind !== "all") params.set("kind", state.kind);
  if (state.notWatched) params.set("filter", "not-watched");
  const written = params.toString();
  return written ? `?${written}` : "";
}
