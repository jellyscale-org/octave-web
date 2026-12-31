import type { DisplayTitle, PlainWordKey } from "./display.ts";
import { filterIds, sortIds, type SortId } from "./preferences.ts";
import { nextEpisode, withoutArticle } from "./display.ts";
import { sampleLibrary } from "./home.ts";
import type { ViewerValue } from "./viewer.tsx";
import { words } from "../words.ts";

export type BrowseKind = "films" | "shows";
export type { SortId } from "./preferences.ts";

export const letters = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")] as const;

const sortKeys: Record<SortId, PlainWordKey> = {
  titleAsc: "sort.titleAscending",
  titleDesc: "sort.titleDescending",
  newest: "sort.newestAdded",
  oldest: "sort.oldestAdded",
};

const collator = new Intl.Collator();

export function sortWord(sort: SortId): string {
  return words[sortKeys[sort]]();
}

export function sortName(title: DisplayTitle): string {
  return withoutArticle(title.name);
}

export function letterOf(title: DisplayTitle): string {
  // Accents are ignored too, as the server files "Émile" under E.
  const first = sortName(title).normalize("NFD").charAt(0).toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
}

export function library(kind: BrowseKind, historyOf: string | null): readonly DisplayTitle[] {
  const unique = new Map<string, DisplayTitle>();
  const titles = sampleLibrary(historyOf);
  titles.forEach((title, index) => {
    if (title.kind !== (kind === "films" ? "film" : "show")) return;
    if (!unique.has(title.id)) unique.set(title.id, { ...title, added: title.added ?? titles.length - index });
  });
  return [...unique.values()];
}

// How long the title still runs if started now: from the viewer's place, or a show's next episode.
export function minutesToGo(title: DisplayTitle, viewer: ViewerValue): number {
  const place = viewer.hasPlace(Boolean(title.place)) ? title.place : undefined;
  if (place) return place.leftMinutes;
  if (title.kind === "show") return nextEpisode(title)?.episode.minutes ?? title.minutes;
  return title.minutes;
}

// The first release offers no watched controls on a poster: its title menu and place line return together.
export const watchControlsOffered = false;

export function sortTitles(titles: readonly DisplayTitle[], sort: SortId): DisplayTitle[] {
  const direction = sort === "titleDesc" || sort === "oldest" ? -1 : 1;
  return [...titles].sort((first, second) => {
    if (sort === "titleAsc" || sort === "titleDesc") {
      return direction * collator.compare(sortName(first), sortName(second));
    }
    const added = (first.added ?? 0) - (second.added ?? 0);
    return direction * (added || collator.compare(first.name, second.name));
  });
}

// The address wins where it names a sort; otherwise what this device kept.
export function readSort(search: string, kept: SortId): SortId {
  return sortIds.find((item) => item === new URLSearchParams(search).get("sort")) ?? kept;
}

// A filter the app no longer has, such as an old length filter, left in an address.
export function namesUnknownFilter(search: string): boolean {
  const known: readonly string[] = [...filterIds, "none"];
  return new URLSearchParams(search).getAll("filter").some((value) => !known.includes(value));
}

// Filters are never in the address: with `noFilters`, one that named some says there are none.
export function sortSearch(sort: SortId, { noFilters = false } = {}): string {
  const params = new URLSearchParams();
  if (sort !== "titleAsc") params.set("sort", sort);
  if (noFilters) params.set("filter", "none");
  const written = params.toString();
  return written ? `?${written}` : "";
}
