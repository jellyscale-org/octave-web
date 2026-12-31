import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { BrowseKind, SortId } from "./browse.ts";
import { answersEra, keptAnswers } from "./keptAnswers.ts";
import { ListLoader, listsFromServer, type ServerList } from "./serverLists.ts";
import { onTitleChange } from "./titleChanges.ts";
import { noFilters, type TitleFilters } from "./titleFilters.ts";

const idle = new ListLoader("films", "titleAsc", noFilters);

// The list each kind showed last, with the order and filters it was asked for.
interface KeptList {
  key: string;
  loader: ListLoader;
}

const keptLists = keptAnswers<KeptList>(2);
// A list of titles not watched yet stays through a mark, so a title just finished keeps its place until the list next
// loads.
const unwatchedLists = keptAnswers<KeptList>(2, { throughMarks: true });

const listsFor = (filters: TitleFilters) => (filters.notWatched ? unwatchedLists : keptLists);
// One order and set of filters; the genre comes last, as it may hold anything.
export const listKey = (sort: SortId, filters: TitleFilters) => `${sort} ${filters.notWatched} ${filters.genre ?? ""}`;

export function noteListsWatched(titleId: string, watched: boolean): void {
  for (const kind of ["films", "shows"]) unwatchedLists.kept(kind)?.loader.noteWatched(titleId, watched);
}

// The viewer went somewhere other than a title's page or its player: the next list of titles not watched yet loads anew.
export function forgetUnwatchedList(kind: BrowseKind): void {
  unwatchedLists.forget(kind);
}

// A list already shown here shows at once, as far as it was loaded.
function keptList(kind: BrowseKind, sort: SortId, filters: TitleFilters): ListLoader | undefined {
  if (!listsFromServer) return undefined;
  const kept = listsFor(filters).kept(kind);
  return kept?.key === listKey(sort, filters) && kept.loader.snapshot.status === "ready" ? kept.loader : undefined;
}

// The server's list for one kind, order and set of filters; `attempt` changes to ask again after the first page failed.
export function useServerList(kind: BrowseKind, sort: SortId, filters: TitleFilters, attempt: number): { list: ServerList; loader: ListLoader } {
  const key = `${attempt} ${listKey(sort, filters)}`;
  const [held, setHeld] = useState(() => ({ key, loader: keptList(kind, sort, filters) ?? idle }));
  const opening = useRef(true);
  useEffect(() => {
    if (!listsFromServer) return;
    // Only opening the page again shows the list as it was left. A change of order or filters loads anew, even back to
    // an earlier choice.
    const kept = opening.current ? keptList(kind, sort, filters) : undefined;
    opening.current = false;
    const loader = kept ?? new ListLoader(kind, sort, filters);
    const keep = () => listsFor(filters).keep(kind, { key: listKey(sort, filters), loader }, answersEra());
    setHeld({ key, loader });
    if (kept) {
      kept.resumePaging();
      // Asking again would take away a title finished since.
      if (!filters.notWatched) void kept.refresh();
    } else {
      keep();
      void loader.start();
    }
    const stopListening = onTitleChange((change) => {
      if (change === "watching" && filters.notWatched) return;
      keep();
      loader.titleChanged();
    });
    return () => {
      stopListening();
      loader.stop();
    };
  }, [kind, sort, filters, attempt, key]);
  const loader = held.loader;
  const list = useSyncExternalStore(loader.subscribe, loader.read);
  // A loader for another order, other filters or an earlier try is never drawn as this one, not even for the render
  // before it starts.
  if (held.key !== key) return { list: { status: "loading" }, loader };
  return { list, loader };
}
