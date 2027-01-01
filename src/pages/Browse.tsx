import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { SortMenu, WideFilters, type Filtering } from "../components/BrowseFilters.tsx";
import { FilterPill, SortPill } from "../components/BrowsePill.tsx";
import { LetterIndex } from "../components/LetterIndex.tsx";
import { LetterStrip } from "../components/LetterStrip.tsx";
import { ListPlaceholders, ListProblem } from "../components/ListStates.tsx";
import { FaintWordmark } from "../components/States.tsx";
import { PosterGrid, type PosterGridHandle } from "../components/PosterGrid.tsx";
import { focusControl, useBrowseLayout } from "../components/browseLayout.ts";
import { savedCardIndex, useFocusOnNavigate } from "../components/focus.ts";
import { usePatience } from "../components/usePatience.ts";
import {
  letterOf,
  library,
  letters,
  namesUnknownFilter,
  readSort,
  sortSearch,
  sortTitles,
  sortWord,
  watchControlsOffered,
  type BrowseKind,
  type SortId,
} from "../data/browse.ts";
import { useGenres } from "../data/serverGenres.ts";
import { listsFromServer, type ListProblem as ListProblemValue } from "../data/serverLists.ts";
import { filtersOn, noFilters, offeredGenres, setTitleFilters, useTitleFilters, type TitleFilters } from "../data/titleFilters.ts";
import { cleanName, isolate } from "../data/untrusted.ts";
import { listKey, useServerList } from "../data/useServerList.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";

interface PendingJump {
  letter: string;
  focusCard: boolean;
}

// The order a letter switched away from, and the place in it, for Back to that order.
interface EarlierOrder {
  sort: SortId;
  scroll: number;
  // The last title mounted there: a list loaded in pages needs it again before the place can be restored.
  last: number;
}

// Why nothing is there: everything left was watched, no title matches, or the library has none.
function emptyWords(browsed: BrowseKind, { genre, notWatched }: TitleFilters): { heading: string; body?: string } {
  const kind = browsed === "shows" ? "show" : "film";
  if (notWatched) {
    const heading = genre === undefined ? words["empty.watchedAll"]({ kind }) : words["empty.watchedAllGenre"]({ kind, genre: isolate(cleanName(genre)) });
    return { heading, body: words["empty.watchedAllBody"]() };
  }
  if (genre !== undefined) return { heading: words["empty.genre"]({ kind, genre: isolate(cleanName(genre)) }) };
  const address = window.location.host;
  if (browsed === "films") return { heading: words["empty.filmsTitle"](), body: words["empty.filmsBody"]({ address }) };
  return { heading: words["empty.showsTitle"](), body: words["empty.showsBody"]({ address }) };
}

export function Browse({ kind }: { kind: BrowseKind }) {
  const heading = useFocusOnNavigate();
  const viewer = useViewer();
  const location = useLocation();
  const navigate = useNavigate();
  const layout = useBrowseLayout();
  const narrow = layout === "narrow";
  // The letter the viewer chose or focused; until then, the top title's.
  const [currentLetter, setCurrentLetter] = useState<string | undefined>(undefined);
  // The letter a switch to title order was made for, said under the count until the next change.
  const [switchedFor, setSwitchedFor] = useState<string | undefined>(undefined);
  const [earlier, setEarlier] = useState<EarlierOrder | undefined>(undefined);
  const pendingJump = useRef<PendingJump | undefined>(undefined);
  const pendingPlace = useRef<Omit<EarlierOrder, "sort"> | undefined>(undefined);
  const lastMounted = useRef(0);
  const grid = useRef<PosterGridHandle>(null);
  const [attempt, setAttempt] = useState(0);

  const sort = readSort(location.search, viewer.choices[`${kind}Sort`]);
  const filters = useTitleFilters(kind);
  const narrowed = filtersOn(filters) > 0;
  const genres = offeredGenres(useGenres(kind), filters.genre);
  const { list: server, loader } = useServerList(kind, sort, filters, attempt);
  // The server's list grows in place; this says when it did.
  const version = server.status === "ready" ? server.version : 0;
  const allTitles = useMemo(() => {
    if (!listsFromServer) return library(kind, viewer.historyOf);
    return server.status === "ready" ? server.titles : [];
  }, [kind, viewer.historyOf, server]);
  // Sample builds have their whole library at once; the server's arrives page by page.
  const complete = !listsFromServer || (server.status === "ready" && server.complete);
  // The server sends its list in the order asked for.
  const shown = useMemo(() => (listsFromServer ? allTitles : sortTitles(allTitles, sort)), [allTitles, sort]);
  const byTitle = sort === "titleAsc" || sort === "titleDesc";
  const serverLetters = server.status === "ready" ? server.letters : undefined;
  // The server's list grows in place, as its version says.
  const available = useMemo(() => {
    const present = new Set(serverLetters ?? shown.map(letterOf));
    return letters.filter((letter) => present.has(letter));
  }, [shown, serverLetters, version]);

  const problem = server.status === "refused" || server.status === "failed" ? server : undefined;
  const pageProblem = server.status === "ready" ? server.pageProblem : undefined;

  // The list starts again at its top, and nothing waits for a place in the one before.
  function startOver() {
    setSwitchedFor(undefined);
    setEarlier(undefined);
    setCurrentLetter(undefined);
    pendingJump.current = undefined;
    pendingPlace.current = undefined;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // Try again that starts the list over takes its own button away: focus waits on the heading while the list loads,
  // then goes to the first title, or to the way forward if it fails again.
  const recovering = useRef(false);
  // A new loader reads the list and its letters again from the start.
  function readAgain() {
    if (document.activeElement?.closest(".browse__state")) {
      recovering.current = true;
      heading.current?.focus({ preventScroll: true });
    }
    setAttempt((count) => count + 1);
  }

  // A filter the app no longer has leaves the address.
  const unknownFilter = namesUnknownFilter(location.search);
  useEffect(() => {
    if (!unknownFilter) return;
    navigate({ pathname: `/${kind}`, search: sortSearch(sort, { noFilters: true }) }, { replace: true });
  }, [unknownFilter, kind, navigate, sort]);

  // A letter chosen in another order waits for the list to be redrawn in title order, and one not loaded yet for the
  // pages still coming; the jump mounts its card synchronously, which React allows only once this commit is done.
  // A letter whose titles have all gone ends at the list's first title.
  useLayoutEffect(() => {
    const pending = pendingJump.current;
    if (!pending || !byTitle) return;
    pendingJump.current = undefined;
    // A list with a problem has no jump waiting: asking again is the viewer's to do.
    if (problem || pageProblem) return;
    queueMicrotask(() => {
      const found = grid.current?.jump(pending.letter, pending.focusCard) ?? false;
      if (found || pendingJump.current !== undefined) return;
      const first = shown.at(0);
      if (first && serverLetters && !serverLetters.includes(pending.letter)) {
        setCurrentLetter(undefined);
        grid.current?.jump(letterOf(first), pending.focusCard);
        return;
      }
      if (complete) return;
      pendingJump.current = pending;
      loader.jump(pending.letter);
    });
  }, [byTitle, shown, complete, version, loader, serverLetters, problem, pageProblem]);

  // Back to the earlier order returns to the place in it, once the list is loaded that far in that order.
  useLayoutEffect(() => {
    const place = pendingPlace.current;
    if (place === undefined) return;
    if (!complete && allTitles.length <= place.last) return loader.loadThrough(place.last);
    pendingPlace.current = undefined;
    // After this commit: a grid drawn in it, from a list kept, reaches its full height in its own layout effect.
    queueMicrotask(() => window.scrollTo({ top: place.scroll, behavior: "instant" }));
  }, [allTitles, complete, version, loader]);

  // A tab opened again at a card its list has not loaded yet asks for the titles up to that card, as Back to an earlier
  // order does, so the card and the place it was left at are there to go back to.
  const wantedCard = listsFromServer ? savedCardIndex() : undefined;
  useLayoutEffect(() => {
    if (wantedCard === undefined || complete || allTitles.length > wantedCard) return;
    loader.loadThrough(wantedCard);
  }, [wantedCard, allTitles, complete, loader]);

  function pickFilters(next: TitleFilters) {
    if (listKey(sort, next) === listKey(sort, filters)) return;
    setTitleFilters(kind, next);
    startOver();
  }

  // The button goes with the empty list, so focus waits on the heading, then goes to the first title.
  function showAll() {
    recovering.current = true;
    heading.current?.focus({ preventScroll: true });
    pickFilters(noFilters);
  }

  // A sort is kept on this device; where it can't be, the list stays as it is and the page says why.
  function pickSort(next: SortId): boolean {
    if (!viewer.setChoice(`${kind}Sort`, next)) return false;
    navigate({ pathname: `/${kind}`, search: sortSearch(next) }, { replace: true });
    startOver();
    return true;
  }

  // In another order, a letter first switches to title order, kept like any sort, and says so.
  function chooseLetter(letter: string, focusCard: boolean) {
    setCurrentLetter(letter);
    if (byTitle) {
      if (switchedFor) setSwitchedFor(letter);
      const found = grid.current?.jump(letter, focusCard) ?? false;
      pendingJump.current = found || complete ? undefined : { letter, focusCard };
      if (pendingJump.current) loader.jump(letter);
      return;
    }
    const from = { sort, scroll: window.scrollY, last: lastMounted.current };
    if (!pickSort("titleAsc")) return;
    setCurrentLetter(letter);
    setSwitchedFor(letter);
    setEarlier(from);
    pendingJump.current = { letter, focusCard };
  }

  function onRange(last: number) {
    lastMounted.current = last;
    if (listsFromServer) loader.reach(last);
  }

  function backToEarlier() {
    if (!earlier || !pickSort(earlier.sort)) return;
    pendingPlace.current = { scroll: earlier.scroll, last: earlier.last };
    focusControl("sort");
  }

  const count = (value: number) => words[kind === "films" ? "format.filmCount" : "format.showCount"]({ count: value });
  // The server gives no count: it is known once every page is in.
  const countWords = complete ? count(allTitles.length) : "";
  const waiting = listsFromServer && !problem && allTitles.length === 0 && !complete;
  const empty = emptyWords(kind, filters);
  const hasTitles = allTitles.length > 0;
  // The sort and the letters stay in place while the list loads, so the grid never moves when the titles arrive.
  const controlsShown = hasTitles || waiting;
  // A list that failed keeps its sort and filters, which ask again, and one with nothing left keeps what narrowed it.
  const listEmpty = !controlsShown && problem === undefined;
  const sortShown = !listEmpty || narrowed;
  // Sort or a letter can take focus while the list loads; if the list then comes back empty, that control can go, and
  // focus moves to the words saying so instead of being lost. Focus that was never on the page stays where it was. A
  // problem gives focus to its way forward only when nothing has it.
  const wasEmpty = useRef(listEmpty);
  const lastFocused = useRef<Element | null>(null);
  useEffect(() => {
    const note = (event: globalThis.FocusEvent) => {
      lastFocused.current = event.target instanceof Element ? event.target : null;
    };
    document.addEventListener("focusin", note);
    return () => document.removeEventListener("focusin", note);
  }, []);
  const focusLost = () => document.activeElement === document.body && lastFocused.current?.isConnected === false;
  useLayoutEffect(() => {
    const emptied = !wasEmpty.current && listEmpty;
    wasEmpty.current = listEmpty;
    if (!emptied || !focusLost()) return;
    document.querySelector<HTMLElement>("#browse-grid")?.focus();
  }, [listEmpty]);

  // A list that starts again on its own takes the focused card with it, and focus waits the same way.
  useEffect(() => {
    if (!waiting || !focusLost()) return;
    recovering.current = true;
    heading.current?.focus({ preventScroll: true });
  }, [waiting]);

  useEffect(() => {
    if (!recovering.current || waiting) return;
    recovering.current = false;
    // Focus the viewer moved while the list loaded is theirs, and stays.
    const parked = document.activeElement === heading.current || document.activeElement === document.body;
    if (!parked) return;
    const box = document.getElementById("browse-grid");
    const target = problem ? (box?.querySelector("button, a") ?? box?.querySelector("[role='alert']")) : box?.querySelector("[data-index='0']");
    (target as HTMLElement | null | undefined ?? box)?.focus();
  }, [waiting, problem]);

  // One wait for each request: placeholders and the spoken "Loading…" show together after it, never carried over
  // from an earlier order, filter or try.
  const patient = usePatience(waiting && `${kind} ${attempt} ${listKey(sort, filters)}`);

  // Try again on a later page waits for its answer; another failure is a new problem, so the line says it again.
  const [retried, setRetried] = useState<ListProblemValue | undefined>(undefined);
  const pageRetrying = pageProblem !== undefined && retried === pageProblem;
  function retryPage() {
    if (!pageProblem) return;
    // What the page holds is out of date, so the cursor held is no use any more: the list is read from its start.
    if (pageProblem.status === "refused" && pageProblem.action === "reload") return readAgain();
    setRetried(pageProblem);
    loader.retry();
  }
  // When the page comes, focus left with its Try again goes on to the page's first title.
  const pageEnd = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (pageProblem) {
      pageEnd.current = allTitles.length;
      return;
    }
    const first = pageEnd.current;
    pageEnd.current = undefined;
    if (first === undefined || !focusLost()) return;
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`#browse-grid [data-index='${first}']`);
      (card ?? document.querySelector<HTMLElement>(`#browse-grid [data-index='${first - 1}']`))?.focus();
    });
  }, [pageProblem, allTitles]);
  const topTitle = shown.at(0);
  const topLetter = topTitle ? letterOf(topTitle) : undefined;
  const current = byTitle ? (currentLetter ?? topLetter) : undefined;
  const filtering: Filtering = { kind, filters, genres, onFilter: pickFilters };
  const status = switchedFor ? words["letters.switchedToTitle"]({ letter: switchedFor }) : "";

  const pageClass = narrow ? "browse browse--narrow" : "browse";

  return (
    <div className={pageClass}>
      <div className="browse__head">
        <h1 className="page-heading" tabIndex={-1} ref={heading}>{words[kind === "films" ? "heading.films" : "heading.shows"]()}</h1>
        <p className="browse__count" aria-live="polite">
          {/* Heard, not shown: the placeholders are the only sign on screen. */}
          {patient ? <span className="visually-hidden">{words["state.loading"]()}</span> : countWords}
        </p>
        {!narrow && sortShown && (
          <div className="browse__tools">
            {/* Sample builds have only their order to choose. */}
            {listsFromServer && <WideFilters {...filtering} />}
            <SortMenu sort={sort} onPick={pickSort} className="chip" />
          </div>
        )}
        <div className="browse__switched">
          <p className="browse__status" role="status">{status}</p>
          {switchedFor && earlier && (
            <button className="button button--quiet browse__back" type="button" onClick={backToEarlier}>
              {words["letters.backToOrder"]({ order: sortWord(earlier.sort) })}
            </button>
          )}
        </div>
      </div>
      {viewer.preferenceError && <p className="browse__message" role="alert">{viewer.preferenceError}</p>}
      <div className="browse__body">
        <div className="browse__content">
          {problem && <ListProblem problem={problem} failed={words[kind === "films" ? "error.loadYourFilms" : "error.loadYourShows"]()} onRetry={readAgain} />}
          {patient && <ListPlaceholders />}
          {!problem && !waiting && (
            <PosterGrid
              ref={grid}
              titles={shown}
              kind={kind}
              emptyMessage={empty.heading}
              emptyBody={empty.body}
              onActiveLetter={setCurrentLetter}
              onRange={onRange}
              watchControls={watchControlsOffered}
              takesColor
              order={listKey(sort, filters)}
            />
          )}
          {pageProblem && (
            <ListProblem
              problem={pageProblem}
              failed={words[kind === "films" ? "error.loadMoreFilms" : "error.loadMoreShows"]()}
              onRetry={retryPage}
              retrying={pageRetrying}
              placement="end"
            />
          )}
          {narrowed && complete && !hasTitles && (
            <button className="button button--secondary browse__clear" type="button" onClick={showAll}>
              {words["action.showAll"]({ kind: kind === "shows" ? "show" : "film" })}
            </button>
          )}
        </div>
        {!narrow && controlsShown && (
          <div className="browse__letters">
            <LetterIndex available={available} current={current} onChoose={chooseLetter} />
          </div>
        )}
        {narrow && controlsShown && (
          <LetterStrip
            available={available}
            current={current}
            onPreview={byTitle ? (letter) => grid.current?.preview(letter) : undefined}
            onChoose={chooseLetter}
          />
        )}
      </div>
      {/* With no title, nothing colors the ground. */}
      {!hasTitles && !waiting && <FaintWordmark />}
      {/* At the window's foot, so it comes last in the page as it does on screen. */}
      {narrow && sortShown && (
        <div className="browse__pill">
          {listsFromServer ? (
            <FilterPill {...filtering} sort={sort} onSort={pickSort} count={complete ? allTitles.length : undefined} />
          ) : (
            <SortPill sort={sort} onPick={pickSort} />
          )}
        </div>
      )}
    </div>
  );
}
