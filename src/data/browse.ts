import type { DisplayTitle, PlainWordKey } from "./display.ts";
import { filterIds, sortIds, type FilterId, type SortId } from "./preferences.ts";
import { nextEpisode, placeKey, withoutArticle } from "./display.ts";
import { sampleLibrary } from "./home.ts";
import type { ViewerValue } from "./viewer.tsx";
import { words } from "../words.ts";

export type BrowseKind = "films" | "shows";
export type { FilterId, SortId } from "./preferences.ts";

export interface BrowseState {
  sort: SortId;
  filters: readonly FilterId[];
  // Minutes since midnight of the time chosen in Finish by, if one is.
  finishBy?: number;
}

export interface FilterOption {
  id: FilterId;
  label: string;
  matches: (title: DisplayTitle) => boolean;
}

export const letters = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")] as const;

const minute = 60_000;
const day = 24 * 60;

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
  const place = viewer.hasPlace(placeKey(title), Boolean(title.place)) ? title.place : undefined;
  if (place) return place.leftMinutes;
  if (title.kind === "show") return nextEpisode(title)?.episode.minutes ?? title.minutes;
  return title.minutes;
}

const carriesWatching = (titles: readonly DisplayTitle[]) => titles.some((title) => title.watched !== undefined);
export const carriesRunningTimes = (titles: readonly DisplayTitle[]) => titles.some((title) => title.minutes > 0);

// The first release offers sort alone and no watched controls. The watch filter, Finish by, the whole Filter and sort
// sheet and each poster's title menu and place line return together. Off, no filter kept on this device or named in the
// address applies either.
export const watchControlsOffered = false;

// Each quick filter appears only once the list carries what it reads.
export function filterOptions(titles: readonly DisplayTitle[], viewer: ViewerValue): FilterOption[] {
  const options: FilterOption[] = [];
  if (carriesWatching(titles)) {
    options.push(
      {
        id: "not-watched",
        label: words["filter.notWatched"](),
        matches: (title) => !viewer.isWatched(placeKey(title), title.watched),
      },
      {
        id: "in-progress",
        label: words["filter.inProgress"](),
        matches: (title) => viewer.hasPlace(placeKey(title), Boolean(title.place)) && !viewer.isWatched(placeKey(title), title.watched),
      },
    );
  }
  return options;
}

export function minutesOfDay(now: number): number {
  const date = new Date(now);
  return date.getHours() * 60 + date.getMinutes();
}

// The chosen time as an instant: the nearest occurrence of that clock time, which may be just past.
export function finishInstant(finishBy: number, now: number): number {
  const ahead = (finishBy - minutesOfDay(now) + day) % day;
  const offset = ahead > day / 2 ? ahead - day : ahead;
  const start = new Date(now);
  start.setSeconds(0, 0);
  return start.getTime() + offset * minute;
}

// Five times half an hour apart, the first a whole or half hour at least 45 minutes away.
export function finishChoices(now: number): number[] {
  const earliest = minutesOfDay(now) + 45;
  const first = Math.ceil(earliest / 30) * 30;
  return [0, 1, 2, 3, 4].map((step) => (first + step * 30) % day);
}

// A chosen time that has passed returns to any time.
export function activeFinish(finishBy: number | undefined, now: number): number | undefined {
  if (finishBy === undefined) return undefined;
  return finishInstant(finishBy, now) > now ? finishBy : undefined;
}

export function applyState(
  titles: readonly DisplayTitle[],
  options: readonly FilterOption[],
  state: BrowseState,
  passesFinish: (title: DisplayTitle) => boolean = () => true,
): DisplayTitle[] {
  const active = options.filter((option) => state.filters.includes(option.id));
  const found = titles.filter((title) => passesFinish(title) && active.every((option) => option.matches(title)));
  const direction = state.sort === "titleDesc" || state.sort === "oldest" ? -1 : 1;
  return found.sort((first, second) => {
    if (state.sort === "titleAsc" || state.sort === "titleDesc") {
      return direction * collator.compare(sortName(first), sortName(second));
    }
    const added = (first.added ?? 0) - (second.added ?? 0);
    return direction * (added || collator.compare(first.name, second.name));
  });
}

function readFinish(value: string | null): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return undefined;
  return hours * 60 + minutes;
}

function writeFinish(finishBy: number): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(finishBy / 60))}:${pad(finishBy % 60)}`;
}

// The address wins where it names a sort or filters; otherwise what this device kept.
export function readState(search: string, kept: BrowseState): BrowseState {
  const params = new URLSearchParams(search);
  const sort = sortIds.find((item) => item === params.get("sort")) ?? kept.sort;
  if (!params.has("filter") && !params.has("finish")) return { ...kept, sort };
  return {
    sort,
    filters: filterIds.filter((id) => params.getAll("filter").includes(id)),
    finishBy: readFinish(params.get("finish")),
  };
}

// A filter the app no longer has, such as an old length filter, left in an address.
export function namesUnknownFilter(search: string): boolean {
  const known: readonly string[] = [...filterIds, "none"];
  return new URLSearchParams(search).getAll("filter").some((value) => !known.includes(value));
}

// With `noFilters`, an address left with no filters says so, so this device's kept filters don't take its place.
export function stateSearch(state: BrowseState, { noFilters = false } = {}): string {
  const params = new URLSearchParams();
  if (state.sort !== "titleAsc") params.set("sort", state.sort);
  for (const filter of state.filters) params.append("filter", filter);
  if (state.finishBy !== undefined) params.set("finish", writeFinish(state.finishBy));
  if (noFilters && !params.has("filter") && !params.has("finish")) params.set("filter", "none");
  const written = params.toString();
  return written ? `?${written}` : "";
}
