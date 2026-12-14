import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ClearAll, QuickFilters, SortMenu, type FinishBy } from "../components/BrowseFilters.tsx";
import { FilterPill, SortPill } from "../components/BrowsePill.tsx";
import { FilterSheet } from "../components/FilterSheet.tsx";
import { LetterIndex } from "../components/LetterIndex.tsx";
import { LetterStrip } from "../components/LetterStrip.tsx";
import { ListPlaceholders, ListProblem } from "../components/ListStates.tsx";
import { FaintWordmark } from "../components/States.tsx";
import { PosterGrid, type PosterGridHandle } from "../components/PosterGrid.tsx";
import { focusControl, useBrowseLayout } from "../components/browseLayout.ts";
import { savedCardIndex, useFocusOnNavigate } from "../components/focus.ts";
import { useMinuteClock } from "../components/useClock.ts";
import { usePatience } from "../components/usePatience.ts";
import {
  activeFinish,
  applyState,
  carriesRunningTimes,
  filterOptions,
  finishInstant,
  letterOf,
  library,
  letters,
  minutesOfDay,
  minutesToGo,
  namesUnknownFilter,
  readState,
  sortWord,
  stateSearch,
  watchControlsOffered,
  type BrowseKind,
  type BrowseState,
  type FilterId,
  type SortId,
} from "../data/browse.ts";
import { listsFromServer, useServerList, type ListProblem as ListProblemValue } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";

const minute = 60_000;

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

export function Browse({ kind }: { kind: BrowseKind }) {
  const heading = useFocusOnNavigate();
  const viewer = useViewer();
  const location = useLocation();
  const navigate = useNavigate();
  const now = useMinuteClock();
  const layout = useBrowseLayout();
  const narrow = layout === "narrow";
  // The letter the viewer chose or focused; until then, the top title's.
  const [currentLetter, setCurrentLetter] = useState<string | undefined>(undefined);
  // The letter a switch to title order was made for, said under the count until the next change.
  const [switchedFor, setSwitchedFor] = useState<string | undefined>(undefined);
  const [earlier, setEarlier] = useState<EarlierOrder | undefined>(undefined);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pendingJump = useRef<PendingJump | undefined>(undefined);
  const pendingPlace = useRef<Omit<EarlierOrder, "sort"> | undefined>(undefined);
  const lastMounted = useRef(0);
  const grid = useRef<PosterGridHandle>(null);
  const [attempt, setAttempt] = useState(0);

  const parsed = useMemo(() => {
    const keptFinish = viewer.preferences[`${kind}FinishBy`];
    return readState(location.search, {
      sort: viewer.preferences[`${kind}Sort`],
      filters: viewer.preferences[`${kind}Filters`],
      finishBy: keptFinish === null ? undefined : minutesOfDay(keptFinish),
    });
  }, [location.search, kind, viewer.preferences]);
  const { list: server, loader } = useServerList(kind, parsed.sort, attempt);
  // The server's list grows in place; this says when it did.
  const version = server.status === "ready" ? server.version : 0;
  const allTitles = useMemo(() => {
    if (!listsFromServer) return library(kind, viewer.historyOf);
    return server.status === "ready" ? server.titles : [];
  }, [kind, viewer.historyOf, server]);
  // Sample builds have their whole library at once; the server's arrives page by page.
  const complete = !listsFromServer || (server.status === "ready" && server.complete);
  const options = useMemo(() => (watchControlsOffered ? filterOptions(allTitles, viewer) : []), [allTitles, viewer]);
  const offersFinish = useMemo(() => watchControlsOffered && carriesRunningTimes(allTitles), [allTitles]);
  const canFilter = options.length > 0 || offersFinish;
  const state = useMemo(() => {
    const filters = parsed.filters.filter((id) => options.some((option) => option.id === id));
    return { ...parsed, filters, finishBy: offersFinish ? parsed.finishBy : undefined };
  }, [parsed, options, offersFinish]);
  const finishBy = activeFinish(state.finishBy, now);
  const shown = useMemo(() => {
    // The server sends its list in the order asked for, and nothing a filter could read.
    if (listsFromServer) return allTitles;
    if (finishBy === undefined) return applyState(allTitles, options, state);
    const deadline = finishInstant(finishBy, now);
    return applyState(allTitles, options, state, (title) => now + minutesToGo(title, viewer) * minute <= deadline);
  }, [allTitles, options, state, finishBy, now, viewer]);
  const byTitle = state.sort === "titleAsc" || state.sort === "titleDesc";
  const filtersOn = state.filters.length + (finishBy === undefined ? 0 : 1);
  const serverLetters = server.status === "ready" ? server.letters : undefined;
  // The server's list grows in place, as its version says.
  const available = useMemo(() => {
    const present = new Set(serverLetters ?? shown.map(letterOf));
    return letters.filter((letter) => present.has(letter));
  }, [shown, serverLetters, version]);

  function write(next: Partial<BrowseState>) {
    setSwitchedFor(undefined);
    setEarlier(undefined);
    // The list starts again at its top.
    setCurrentLetter(undefined);
    navigate({ pathname: `/${kind}`, search: stateSearch({ ...state, ...next }) }, { replace: true });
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

  // A chosen time that has passed returns to any time, in the address and on this device too; a filter the app
  // no longer has leaves the address.
  const finishPassed = state.finishBy !== undefined && finishBy === undefined;
  const unknownFilter = namesUnknownFilter(location.search);
  useEffect(() => {
    if (!finishPassed && !unknownFilter) return;
    if (finishPassed && viewer.preferences[`${kind}FinishBy`] !== null) viewer.rememberPreference(`${kind}FinishBy`, null);
    navigate({ pathname: `/${kind}`, search: stateSearch({ ...state, finishBy }, { noFilters: true }) }, { replace: true });
  }, [finishPassed, unknownFilter, finishBy, kind, navigate, state, viewer]);

  // A letter chosen in another order waits for the list to be redrawn in title order, and one not loaded yet for the
  // pages still coming; the jump mounts its card synchronously, which React allows only once this commit is done.
  useLayoutEffect(() => {
    const pending = pendingJump.current;
    if (!pending || !byTitle) return;
    pendingJump.current = undefined;
    queueMicrotask(() => {
      const found = grid.current?.jump(pending.letter, pending.focusCard) ?? false;
      if (found || complete || pendingJump.current !== undefined) return;
      pendingJump.current = pending;
      loader.jump(pending.letter);
    });
  }, [byTitle, shown, complete, version, loader]);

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

  // The address and the page carry the filters; this device remembers them where its storage allows.
  function keep(filters: readonly FilterId[], finish: number | undefined) {
    viewer.rememberPreference(`${kind}Filters`, filters);
    viewer.rememberPreference(`${kind}FinishBy`, finish === undefined ? null : finishInstant(finish, now));
  }

  function toggleFilter(id: FilterId) {
    const filters = state.filters.includes(id) ? state.filters.filter((item) => item !== id) : [...state.filters, id];
    keep(filters, finishBy);
    write({ filters });
  }

  function pickFinish(time: number | undefined) {
    keep(state.filters, time);
    write({ finishBy: time });
  }

  function clearAll() {
    keep([], undefined);
    write({ filters: [], finishBy: undefined });
  }

  // A sort is kept on this device; where it can't be, the list stays as it is and the page says why.
  function pickSort(sort: SortId): boolean {
    if (!viewer.setPreference(`${kind}Sort`, sort)) return false;
    write({ sort });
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
    const from = { sort: state.sort, scroll: window.scrollY, last: lastMounted.current };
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
  let countWords = count(allTitles.length);
  if (filtersOn > 0) countWords = words["filter.ofTotal"]({ shown: shown.length.toLocaleString(), total: count(allTitles.length) });
  // The server gives no count: it is known once every page is in.
  if (!complete) countWords = "";
  const problem = server.status === "refused" || server.status === "failed" ? server : undefined;
  const waiting = listsFromServer && !problem && allTitles.length === 0 && !complete;
  const pageProblem = server.status === "ready" ? server.pageProblem : undefined;
  let emptyMessage = words["empty.filtered"]({ kind: kind === "shows" ? "show" : "film" });
  let emptyBody: string | undefined;
  if (allTitles.length === 0) {
    emptyMessage = words[kind === "films" ? "empty.filmsTitle" : "empty.showsTitle"]();
    emptyBody = words[kind === "films" ? "empty.filmsBody" : "empty.showsBody"]({ address: window.location.host });
  }
  const hasTitles = allTitles.length > 0;
  // The sort and the letters stay in place while the list loads, so the grid never moves when the titles arrive.
  const controlsShown = hasTitles || waiting;
  // A list that failed keeps its sort, which asks again in another order.
  const sortShown = controlsShown || problem !== undefined;
  // Sort can take focus while the list loads; if the list then comes back empty, the controls go and focus moves to
  // the words saying so instead of being lost. Focus that was never on the page stays where it was. A problem
  // gives focus to its way forward only when nothing has it.
  const controlsWereShown = useRef(sortShown);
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
    const vanished = controlsWereShown.current && !sortShown;
    controlsWereShown.current = sortShown;
    if (!vanished || !focusLost()) return;
    document.querySelector<HTMLElement>("#browse-grid")?.focus();
  }, [sortShown]);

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
  // from an earlier order or try.
  const patient = usePatience(waiting && `${kind} ${parsed.sort} ${attempt}`);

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
  const finish: FinishBy | undefined = offersFinish ? { chosen: finishBy, now, onPick: pickFinish } : undefined;
  const topTitle = shown.at(0);
  const topLetter = topTitle ? letterOf(topTitle) : undefined;
  const current = byTitle ? (currentLetter ?? topLetter) : undefined;
  const sortMenu = (className: string) => <SortMenu sort={state.sort} onPick={pickSort} className={className} />;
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
        {!narrow && sortShown && <div className="browse__tools">{sortMenu("chip browse__sort")}</div>}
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
      {!narrow && hasTitles && canFilter && (
        <QuickFilters
          options={options}
          selected={state.filters}
          onToggle={toggleFilter}
          finish={finish}
          end={<ClearAll anyOn={filtersOn > 0} onClear={clearAll} className="button button--quiet quick-filters__clear" />}
        />
      )}
      {narrow && sheetOpen && (
        <FilterSheet
          options={options}
          selected={state.filters}
          onToggle={toggleFilter}
          finish={finish}
          sort={state.sort}
          onSort={pickSort}
          shownCount={shown.length}
          anyOn={filtersOn > 0}
          onClear={clearAll}
          onClose={() => setSheetOpen(false)}
        />
      )}
      <div className="browse__body">
        <div className="browse__content">
          {problem && <ListProblem problem={problem} failed={words[kind === "films" ? "error.loadYourFilms" : "error.loadYourShows"]()} onRetry={readAgain} />}
          {patient && <ListPlaceholders />}
          {!problem && !waiting && (
            <PosterGrid
              ref={grid}
              titles={shown}
              kind={kind}
              emptyMessage={emptyMessage}
              emptyBody={emptyBody}
              onActiveLetter={setCurrentLetter}
              endsFrom={finishBy === undefined ? undefined : now}
              onRange={onRange}
              watchControls={watchControlsOffered}
              takesColor
              order={state.sort}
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
          {shown.length === 0 && hasTitles && (
            <button
              className="button button--secondary browse__clear"
              type="button"
              onClick={() => {
                clearAll();
                document.querySelector<HTMLElement>(".quick-filters button")?.focus();
              }}
            >
              {words["action.clearAll"]()}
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
          {canFilter ? <FilterPill count={filtersOn} onOpen={() => setSheetOpen(true)} /> : <SortPill sort={state.sort} onPick={pickSort} />}
        </div>
      )}
    </div>
  );
}
