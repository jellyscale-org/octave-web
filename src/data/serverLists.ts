import { useEffect, useState, useSyncExternalStore } from "react";
import type { Action, Film, LetterListLetter, Show } from "../contract/models.ts";
import { filmLetters, filmPage, showLetters, showPage, type CatalogOrder, type CatalogRequest, type CatalogResult } from "./catalog.ts";
import { letterOf, type BrowseKind, type SortId } from "./browse.ts";
import type { DisplayTitle } from "./display.ts";
import { answersEra, keptAnswers, leavesKept } from "./keptAnswers.ts";
import { letteredArt, posterArt, wideArt } from "./posters.ts";
import { onTitleChange } from "./titleChanges.ts";
import { cleanName } from "./untrusted.ts";

// Vite replaces this at build time: sample builds keep their invented library, every other build asks the server.
export const listsFromServer = !(import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true");

export type ListProblem =
  | { status: "refused"; reason: string; action: Action }
  | { status: "failed" };

export type ServerList =
  | { status: "loading" }
  // The titles loaded so far, in the server's order. The array grows in place; `version` says it changed.
  | {
    status: "ready";
    titles: readonly DisplayTitle[];
    version: number;
    complete: boolean;
    letters: readonly string[] | undefined;
    // A later page that failed: what is shown stays, with a way to ask again.
    pageProblem: ListProblem | undefined;
  }
  | ListProblem;

const serverOrder: Record<SortId, Required<Pick<CatalogRequest, "sort" | "order">>> = {
  titleAsc: { sort: "name", order: "asc" },
  titleDesc: { sort: "name", order: "desc" },
  newest: { sort: "added", order: "desc" },
  oldest: { sort: "added", order: "asc" },
};

const pageSize = 100;

type Listed = Pick<Film | Show, "id" | "name" | "year" | "poster" | "widePicture"> & Partial<Pick<Film, "label" | "watched">>;

function listedArt(entry: Listed): DisplayTitle["art"] {
  const poster = posterArt(entry.poster)?.poster;
  const wide = wideArt(entry.widePicture);
  const lettered = letteredArt(entry.widePicture);
  if (poster === undefined && wide === undefined && lettered === undefined) return undefined;
  return {
    ...(poster === undefined ? {} : { poster }),
    ...(wide === undefined ? {} : { wide }),
    ...(lettered === undefined ? {} : { lettered }),
  };
}

// What a card told, noted as the viewer opens it, so its title's page shows that at once while the rest loads.
const keptCards = keptAnswers<DisplayTitle>(100);

export function noteCard(title: DisplayTitle): void {
  keptCards.keep(title.id, title, answersEra());
}

export function knownCard(id: string): DisplayTitle | undefined {
  return listsFromServer ? keptCards.kept(id) : undefined;
}

// The list tells a name, a year, a film's label and watched mark, and its pictures; everything else waits for the title's own page.
export function displayed(entry: Listed, kind: DisplayTitle["kind"]): DisplayTitle {
  const label = cleanName(entry.label ?? "") || undefined;
  return { id: entry.id, name: entry.name, kind, year: entry.year ?? 0, minutes: 0, seed: 0, label, watched: entry.watched, listOnly: true, art: listedArt(entry) };
}

// The index has no place for other scripts; they file under # there, as the app files them.
function indexLetter(letter: string): string {
  return /^[A-Z#]$/.test(letter) ? letter : "#";
}

export function problemOf<T>(result: CatalogResult<T>): ListProblem {
  if (result.kind === "refused") return { status: "refused", reason: result.reason, action: result.action };
  return { status: "failed" };
}

export async function listPage(kind: BrowseKind, request: CatalogRequest): Promise<CatalogResult<{ titles: DisplayTitle[]; next: string | null }>> {
  if (kind === "films") {
    const films = await filmPage(request);
    if (films.kind !== "ok") return films;
    return { kind: "ok", value: { titles: films.value.films.map((film) => displayed(film, "film")), next: films.value.next } };
  }
  const shows = await showPage(request);
  if (shows.kind !== "ok") return shows;
  return { kind: "ok", value: { titles: shows.value.shows.map((show) => displayed(show, "show")), next: shows.value.next } };
}

async function letterStarts(kind: BrowseKind, order: CatalogOrder): Promise<readonly LetterListLetter[] | undefined> {
  const answer = kind === "films" ? await filmLetters(order) : await showLetters(order);
  return answer.kind === "ok" ? answer.value : undefined;
}

// One list for one kind and order, always one unbroken stretch from where it starts: the start of the list, or
// where a letter begins. Pages load on only as the viewer nears the end. A letter not loaded yet starts the list
// again at the server's place for it; the letters are the way back to anything before it, so no title is skipped.
export class ListLoader {
  private titles: DisplayTitle[] = [];
  private next: string | null = null;
  private asked = new Set<string>();
  private loading = false;
  // The cursor of the page last asked for, to ask again after it failed.
  private resume: string | undefined;
  private problem: ListProblem | undefined;
  // Where the list starts: undefined for the start of the whole list.
  private startLetter: string | undefined;
  // The server's cursor for that start.
  private startFrom: string | undefined;
  // Each new start; a page asked for under an earlier one is dropped.
  private generation = 0;
  private starts: readonly LetterListLetter[] | undefined;
  private startsKnown: Promise<void> = Promise.resolve();
  private last = 0;
  // Load on until the list holds this many titles, to return to a place in it.
  private through = -1;
  // With no letter positions, a letter is found by loading on until it appears.
  private seeking: string | undefined;
  // A letter chosen before the first page and the letters' places are in.
  private wanted: string | undefined;
  private firstPageIn = false;
  private stopped = false;
  // A title changed while an answer was on its way: everything is asked for again once it is in.
  private outdated = false;
  private version = 0;
  snapshot: ServerList = { status: "loading" };
  private readonly listeners = new Set<() => void>();

  private readonly kind: BrowseKind;
  private readonly sort: SortId;

  constructor(kind: BrowseKind, sort: SortId) {
    this.kind = kind;
    this.sort = sort;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  read = () => this.snapshot;

  // Letter positions belong to name order; in another order they only say which letters have titles.
  private askStarts(): Promise<readonly LetterListLetter[] | undefined> {
    const order = serverOrder[this.sort];
    return letterStarts(this.kind, order.sort === "name" ? order.order : "asc");
  }

  async start() {
    this.startsKnown = this.askStarts().then((starts) => {
      this.starts = starts;
    });
    await this.load(undefined);
  }

  // No more pages are asked for, and what the page that left wanted is dropped. A page already asked for is still
  // taken in, so the list can be shown again as it was.
  stop() {
    this.stopped = true;
    this.through = -1;
    this.seeking = undefined;
    this.wanted = undefined;
  }

  resumePaging() {
    this.stopped = false;
  }

  // Asks again for every page shown, from where the list starts, and puts the answers in place of what is shown
  // only once they hold as many titles, so nothing on screen moves for it. A problem leaves what is shown, unless the
  // server decided it: then the titles go and the problem takes the grid's place.
  async refresh() {
    if (this.loading || this.snapshot.status !== "ready") return;
    const generation = this.generation;
    const wanted = this.titles.length;
    this.loading = true;
    const startsLater = this.askStarts();
    const fresh: DisplayTitle[] = [];
    const asked = new Set<string>();
    let from = this.startFrom;
    let next: string | null;
    do {
      if (from !== undefined) asked.add(from);
      const answer = await listPage(this.kind, { ...serverOrder[this.sort], from, limit: pageSize });
      if (generation !== this.generation) return;
      if (answer.kind !== "ok") return this.endRefresh(problemOf(answer));
      fresh.push(...answer.value.titles);
      next = answer.value.next !== null && asked.has(answer.value.next) ? null : answer.value.next;
      from = next ?? undefined;
    } while (next !== null && fresh.length < wanted);
    const starts = await startsLater;
    if (generation !== this.generation) return;
    this.titles = fresh;
    this.next = next;
    this.asked = asked;
    this.problem = undefined;
    this.starts = starts ?? this.starts;
    this.publish();
    this.endRefresh();
  }

  // A title's own facts changed: what is shown stays until every page is in again.
  titleChanged = () => {
    if (this.loading) this.outdated = true;
    else void this.refresh();
  };

  private refreshOutdated(): boolean {
    if (!this.outdated) return false;
    this.outdated = false;
    void this.refresh();
    return this.loading;
  }

  private endRefresh(problem?: ListProblem) {
    this.loading = false;
    if (problem && !leavesKept(problem)) {
      // A list showing a problem is never shown again from memory.
      this.titles = [];
      this.next = null;
      this.problem = problem;
      return this.publish();
    }
    if (this.refreshOutdated()) return;
    this.check();
  }

  // The viewer has cards mounted up to `last`.
  reach = (last: number) => {
    this.last = last;
    this.check();
  };

  // Loads on until the title at `index` is in, or the list ends.
  loadThrough(index: number) {
    this.through = index;
    this.check();
  }

  retry = () => {
    if (!this.problem) return;
    this.problem = undefined;
    void this.load(this.resume);
  };

  // Starts the list at the letter if no title of it is loaded yet.
  jump(letter: string) {
    if (this.stopped) return;
    // Until a start's first page is in, the letter waits for it, so the list never starts again for the same choice.
    if (!this.firstPageIn || (this.loading && this.titles.length === 0)) {
      this.wanted = letter;
      return;
    }
    if (this.titles.some((title) => letterOf(title) === letter)) return;
    const named = serverOrder[this.sort].sort === "name";
    const start = this.starts?.find((entry) => indexLetter(entry.letter) === letter);
    if (named && start) return this.restart(start);
    this.seeking = letter;
    this.check();
  }

  private restart(start: LetterListLetter) {
    this.generation += 1;
    this.titles = [];
    this.next = null;
    this.asked = new Set();
    this.loading = false;
    this.problem = undefined;
    this.startLetter = start.letter;
    this.startFrom = start.from;
    this.snapshot = { status: "loading" };
    this.listeners.forEach((listener) => listener());
    void this.load(start.from);
  }

  private check() {
    if (this.stopped || this.next === null || this.loading || this.problem) return;
    const nearEnd = this.titles.length - 1 <= this.last;
    const short = this.titles.length <= this.through;
    if (nearEnd || short || this.seeking !== undefined) void this.load(this.next);
  }

  private async load(from: string | undefined) {
    const generation = this.generation;
    if (from !== undefined) this.asked.add(from);
    this.resume = from;
    this.loading = true;
    const answer = await listPage(this.kind, { ...serverOrder[this.sort], from, limit: pageSize });
    // The first page shows with its letters, so a letter chosen at once can use the server's place for it.
    await this.startsKnown;
    if (generation !== this.generation) return;
    this.loading = false;
    if (answer.kind !== "ok") {
      this.problem = problemOf(answer);
      return this.publish();
    }
    this.firstPageIn = true;
    this.titles.push(...answer.value.titles);
    const next = answer.value.next;
    // A cursor already asked for would go round the same pages for ever.
    this.next = next !== null && this.asked.has(next) ? null : next;
    if (this.seeking !== undefined && this.titles.some((title) => letterOf(title) === this.seeking)) this.seeking = undefined;
    if (this.next === null) this.seeking = undefined;
    this.publish();
    const wanted = this.wanted;
    this.wanted = undefined;
    if (wanted) this.jump(wanted);
    if (this.refreshOutdated()) return;
    this.check();
  }

  private publish() {
    this.version += 1;
    // With nothing to show, a problem takes the grid's place; after pages already shown, it follows them.
    if (this.problem && this.titles.length === 0) {
      this.snapshot = this.problem;
    } else {
      const letters = this.starts ? [...new Set(this.starts.map((entry) => indexLetter(entry.letter)))] : undefined;
      this.snapshot = {
        status: "ready",
        titles: this.titles,
        version: this.version,
        complete: this.next === null && this.startLetter === undefined && !this.problem,
        letters,
        pageProblem: this.problem,
      };
    }
    this.listeners.forEach((listener) => listener());
  }
}

const idle = new ListLoader("films", "titleAsc");
// Each kind in the two orders a viewer is most likely to come back to.
const keptLists = keptAnswers<ListLoader>(4);

// A list already shown here shows at once, as far as it was loaded, while it is asked for again. A list asked for
// again after a problem starts afresh.
function keptList(kind: BrowseKind, sort: SortId, attempt: number): ListLoader | undefined {
  if (!listsFromServer || attempt > 0) return undefined;
  const kept = keptLists.kept(`${kind} ${sort}`);
  return kept?.snapshot.status === "ready" ? kept : undefined;
}

// The server's list for one kind and order; `attempt` changes to ask again after the first page failed.
export function useServerList(kind: BrowseKind, sort: SortId, attempt: number): { list: ServerList; loader: ListLoader } {
  const key = `${kind} ${sort} ${attempt}`;
  const [held, setHeld] = useState(() => ({ key, loader: keptList(kind, sort, attempt) ?? idle }));
  useEffect(() => {
    if (!listsFromServer) return;
    const kept = keptList(kind, sort, attempt);
    const loader = kept ?? new ListLoader(kind, sort);
    setHeld({ key, loader });
    if (kept) {
      kept.resumePaging();
      void kept.refresh();
    } else {
      keptLists.keep(`${kind} ${sort}`, loader, answersEra());
      void loader.start();
    }
    const stopListening = onTitleChange(() => {
      keptLists.keep(`${kind} ${sort}`, loader, answersEra());
      loader.titleChanged();
    });
    return () => {
      stopListening();
      loader.stop();
    };
  }, [kind, sort, attempt, key]);
  const loader = held.loader;
  const list = useSyncExternalStore(loader.subscribe, loader.read);
  // A loader for another order or an earlier try is never drawn as this one, not even for the render before it starts.
  if (held.key !== key) return { list: { status: "loading" }, loader };
  return { list, loader };
}
