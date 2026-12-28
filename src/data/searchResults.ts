import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { searchPage, type CatalogResult } from "./catalog.ts";
import type { DisplayTitle } from "./display.ts";
import { answersEra, keptAnswers } from "./keptAnswers.ts";
import { findsNothing, sampleMatches } from "./search.ts";
import { displayed, listsFromServer, problemOf, type ListProblem } from "./serverLists.ts";
import { useTitleChanges } from "./titleChanges.ts";

// The server's own page size for a search, asked for by name.
const pageSize = 60;
// A list that keeps changing under the viewer is searched again from the start this many times, then the page says
// it couldn't search, so a server that always answers list-changed never keeps the page asking.
const restartsAtMost = 3;

export type SearchList =
  // Nothing to search for yet.
  | { status: "idle" }
  // The first page is coming. What the last search found stays in place meanwhile, so nothing flickers.
  | { status: "loading"; earlier: readonly DisplayTitle[] }
  | {
    status: "ready";
    // The titles found so far, best match first. The array grows in place; `version` says it changed.
    titles: readonly DisplayTitle[];
    version: number;
    complete: boolean;
    // A later page that failed: what is shown stays, with a way to ask again.
    pageProblem: ListProblem | undefined;
  }
  | ListProblem;

type Page = CatalogResult<{ titles: DisplayTitle[]; next: string | null }>;
type PageAsker = (query: string, from: string | undefined, signal: AbortSignal) => Promise<Page>;

async function serverPage(query: string, from: string | undefined, signal: AbortSignal): Promise<Page> {
  const answer = await searchPage(query, from, pageSize, signal);
  if (answer.kind !== "ok") return answer;
  const titles = answer.value.entries.flatMap((entry) => {
    if (entry.film) return [displayed(entry.film, "film")];
    if (entry.show) return [displayed(entry.show, "show")];
    return [];
  });
  return { kind: "ok", value: { titles, next: answer.value.next } };
}

// A sample build finds every match at once, in one page.
function samplePage(historyOf: string | null): PageAsker {
  return async (query: string): Promise<Page> => ({ kind: "ok", value: { titles: sampleMatches(query, historyOf), next: null } });
}

// What one query finds, page by page as the viewer nears the end.
export class SearchLoader {
  private titles: DisplayTitle[] = [];
  private next: string | null = null;
  private asked = new Set<string>();
  private loading = false;
  private problem: ListProblem | undefined;
  // The cursor of the page last asked for, to ask again after it failed.
  private resume: string | undefined;
  private last = 0;
  // After a restart, pages load on until the list holds as many titles as it showed before.
  private through = -1;
  private restarts = 0;
  // Each restart; a page asked for under an earlier one is dropped.
  private generation = 0;
  private stopped = false;
  // Ends what was asked once the page goes away or a newer search takes its place.
  private asking = new AbortController();
  private version = 0;
  snapshot: SearchList;
  private readonly listeners = new Set<() => void>();
  readonly query: string;
  private readonly page: PageAsker;

  constructor(query: string, earlier: readonly DisplayTitle[], page: PageAsker) {
    this.query = query;
    this.page = page;
    this.snapshot = { status: "loading", earlier };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  read = () => this.snapshot;

  // What this search shows now, for the next one to keep in place while it loads.
  shown(): readonly DisplayTitle[] {
    if (this.snapshot.status === "ready") return this.snapshot.titles;
    if (this.snapshot.status === "loading") return this.snapshot.earlier;
    return [];
  }

  start() {
    void this.load(undefined);
  }

  // No more pages are asked for while the page is away, and a page still coming is no longer waited for: it is asked
  // again on return.
  stop() {
    this.stopped = true;
    this.asking.abort();
  }

  resumePaging() {
    this.stopped = false;
    this.asking = new AbortController();
    this.check();
  }

  // The viewer has cards mounted up to `last`.
  reach = (last: number) => {
    this.last = last;
    this.check();
  };

  retry = () => {
    if (!this.problem) return;
    this.problem = undefined;
    this.publish();
    void this.load(this.resume);
  };

  private check() {
    if (this.stopped || this.next === null || this.loading || this.problem) return;
    const nearEnd = this.titles.length - 1 <= this.last;
    const short = this.titles.length <= this.through;
    if (nearEnd || short) void this.load(this.next);
  }

  // The list changed under a cursor: search again from the start, keeping what is shown until the first page comes.
  private restart() {
    this.restarts += 1;
    this.generation += 1;
    this.through = this.titles.length - 1;
    this.asked = new Set();
    void this.load(undefined);
  }

  private async load(from: string | undefined): Promise<void> {
    const generation = this.generation;
    const { signal } = this.asking;
    if (from !== undefined) this.asked.add(from);
    this.resume = from;
    this.loading = true;
    const answer = await this.page(this.query, from, signal);
    if (generation !== this.generation) return;
    this.loading = false;
    // Given up when the page went away: nothing changes, and the same page is asked again once it is back.
    if (signal.aborted) {
      if (from !== undefined) this.asked.delete(from);
      return this.check();
    }
    if (answer.kind === "refused" && answer.reason === "list-changed" && from !== undefined && this.restarts < restartsAtMost) {
      return this.restart();
    }
    if (answer.kind !== "ok") {
      this.problem = problemOf(answer);
      return this.publish();
    }
    // The first page of a start takes the place of anything shown before it.
    if (from === undefined) this.titles = [];
    this.titles.push(...answer.value.titles);
    const next = answer.value.next;
    // A cursor already asked for would go round the same pages for ever.
    this.next = next !== null && this.asked.has(next) ? null : next;
    this.publish();
    this.check();
  }

  private publish() {
    this.version += 1;
    // With nothing to show, a problem takes the results' place; after pages already shown, it follows them.
    if (this.problem && this.titles.length === 0) {
      this.snapshot = this.problem;
    } else {
      this.snapshot = {
        status: "ready",
        titles: this.titles,
        version: this.version,
        complete: this.next === null && !this.problem,
        pageProblem: this.problem,
      };
    }
    this.listeners.forEach((listener) => listener());
  }
}

const idle: SearchList = { status: "idle" };
const nothing: SearchList = { status: "ready", titles: [], version: 0, complete: true, pageProblem: undefined };
const noLoader = { subscribe: () => () => {}, read: () => idle };
// The last few searches, so Back from a title shows its results at once and in place. They go with a sign-out or a
// change of who is watching.
const keptSearches = keptAnswers<SearchLoader>(4);

// What `query` finds; `attempt` changes to ask again after the first page failed.
export function useSearchResults(query: string, attempt: number, historyOf: string | null): { list: SearchList; loader: SearchLoader | undefined; of: string } {
  const [loader, setLoader] = useState<SearchLoader | undefined>(() => (attempt === 0 ? keptSearches.kept(query) : undefined));
  const shown = useRef<SearchLoader | undefined>(loader);
  const changes = useTitleChanges();

  useEffect(() => {
    // Nothing searched for: the next search has no earlier results to keep in place.
    if (!query || findsNothing(query)) {
      shown.current = undefined;
      setLoader(undefined);
      return;
    }
    const kept = attempt === 0 ? keptSearches.kept(query) : undefined;
    if (kept?.snapshot.status === "ready") {
      shown.current = kept;
      setLoader(kept);
      kept.resumePaging();
      return () => kept.stop();
    }
    const page = listsFromServer ? serverPage : samplePage(historyOf);
    const fresh = new SearchLoader(query, shown.current?.shown() ?? [], page);
    shown.current = fresh;
    setLoader(fresh);
    keptSearches.keep(query, fresh, answersEra());
    fresh.start();
    return () => fresh.stop();
  }, [query, attempt, historyOf, changes]);

  const store = loader ?? noLoader;
  const list = useSyncExternalStore(store.subscribe, store.read);
  if (!query) return { list: idle, loader: undefined, of: query };
  if (findsNothing(query)) return { list: nothing, loader: undefined, of: query };
  // Until the new search starts, the one before it is still what is shown.
  return { list, loader, of: loader?.query ?? query };
}

// The search starts this long after the last key.
const settleMilliseconds = 300;
const searchNowEvents = new EventTarget();

// Enter searches at once, without the wait.
export function searchNow(): void {
  searchNowEvents.dispatchEvent(new Event("now"));
}

// The query to search for: what the address holds once it has stayed the same for a moment, or at once on Enter. A
// page opened with a query, by a link or Back, searches for it at once; one opened by the first key typed waits as
// the keys after it do. An emptied field is empty at once.
export function useSettledQuery(query: string, typed: boolean): string {
  const [settled, setSettled] = useState(typed ? "" : query);
  useEffect(() => {
    if (!query) {
      setSettled("");
      return;
    }
    const settle = () => setSettled(query);
    const timer = window.setTimeout(settle, settleMilliseconds);
    searchNowEvents.addEventListener("now", settle);
    return () => {
      window.clearTimeout(timer);
      searchNowEvents.removeEventListener("now", settle);
    };
  }, [query]);
  return query ? settled : "";
}
