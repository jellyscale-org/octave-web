// Home's genre rows, built once for a profile in one load of the page: genreRows.ts chooses, and this asks the server.
// They are not kept answers, which a title marked or finished clears: these stay as they are until Home next loads.

import { useEffect, useSyncExternalStore } from "react";
import { filmGenres, showGenres } from "./catalog.ts";
import type { DisplayTitle, HomeRow } from "./display.ts";
import { bothAnswered, dayChoosing, localDay, nextGenre, tryGenre, type Choosing } from "./genreRows.ts";
import { listPage } from "./serverLists.ts";

interface Visit {
  profile: string;
  day: string;
  leftOut: ReadonlySet<string>;
  // None until both lists of genres have answered.
  choosing?: Choosing;
  homeOpen: boolean;
  asking: boolean;
}

let visit: Visit | undefined;
const listeners = new Set<() => void>();
const noRows: readonly HomeRow[] = [];

// A sign-in starting or ending drops them.
export function forgetGenreRows(): void {
  visit = undefined;
}

// A mark the server has taken changes that one fact on the title in the rows already built: nothing is asked for again,
// and no title moves.
// shortcut: a mark made while a genre's titles are on their way can leave the old fact in that one new row; note the
// mark for the row on its way if anyone meets it.
export function noteGenreRowsWatched(titleId: string, watched: boolean): void {
  if (!visit?.choosing) return;
  const marked = (title: DisplayTitle) => (title.id === titleId ? { ...title, watched } : title);
  const changed = visit.choosing.rows.map((row) => ({ ...row, titles: row.titles.map(marked) }));
  visit.choosing = { ...visit.choosing, rows: changed };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

async function startChoosing({ profile, day, leftOut }: Visit): Promise<Choosing | undefined> {
  const names = bothAnswered(...await Promise.all([filmGenres(), showGenres()]));
  return names && dayChoosing(profile, day, leftOut, ...names);
}

async function genreTitles(genre: string): Promise<DisplayTitle[] | undefined> {
  const asked = { genre, watched: false, sort: "added", order: "desc", limit: 200 } as const;
  const pages = bothAnswered(...await Promise.all([listPage("films", asked), listPage("shows", asked)]));
  return pages?.flatMap((page) => page.titles);
}

// One genre at a time, so what an earlier row holds is known, and no new one once Home is left or the visit dropped.
async function carryOn(open: Visit): Promise<void> {
  if (open.asking) return;
  open.asking = true;
  open.choosing ??= await startChoosing(open);
  while (open.choosing && open.homeOpen && open === visit) {
    const genre = nextGenre(open.choosing);
    if (genre === undefined) break;
    // Awaited first: a mark made while the genre is on its way changes the rows this one is added to.
    const titles = await genreTitles(genre);
    open.choosing = tryGenre(open.choosing, titles);
    listeners.forEach((listener) => listener());
  }
  open.asking = false;
}

// The rows so far, for as long as the caller is mounted to show them. `continued` is what Continue watching holds, and
// is undefined until it has answered: nothing is asked for before then.
export function useGenreRows(profile: string, continued: readonly DisplayTitle[] | undefined): readonly HomeRow[] {
  const answered = continued !== undefined;

  useEffect(() => {
    if (!continued) return undefined;
    if (visit?.profile !== profile) {
      const leftOut = new Set(continued.map((title) => title.id));
      // shortcut: titles past Continue watching's first page may still be in a row; wait for its pages if viewers have that many.
      visit = { profile, day: localDay(new Date()), leftOut, homeOpen: false, asking: false };
    }
    const open = visit;
    open.homeOpen = true;
    void carryOn(open);
    return () => {
      open.homeOpen = false;
    };
    // Only whether it has answered: a later page or a removed card changes no row.
  }, [profile, answered]);

  return useSyncExternalStore(subscribe, () => (visit?.profile === profile ? visit.choosing?.rows : undefined) ?? noRows);
}
