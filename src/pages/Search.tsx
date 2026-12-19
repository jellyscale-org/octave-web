import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router";
import { ListPlaceholders, ListProblem } from "../components/ListStates.tsx";
import { PosterGrid, type PosterGridHandle } from "../components/PosterGrid.tsx";
import { FaintWordmark } from "../components/States.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { usePatience } from "../components/usePatience.ts";
import type { DisplayTitle } from "../data/display.ts";
import { cleanQuery, readSearchQuery } from "../data/search.ts";
import { useSearchResults, useSettledQuery, type SearchList } from "../data/searchResults.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";

// Said once for each search as its first answer comes: whether it found anything. A search that changes while the
// viewer types is heard only once it has settled.
function useAnnouncement(list: SearchList, of: string, attempt: number): string {
  const [message, setMessage] = useState("");
  const said = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (list.status !== "ready" || !of) return;
    const key = `${attempt} ${of}`;
    if (said.current === key) return;
    said.current = key;
    setMessage(words[list.titles.length > 0 ? "search.resultsFor" : "search.noMatchesFor"]({ query: of }));
  }, [list, of, attempt]);
  return message;
}

export function Search() {
  // Typing in the bar opens this page; the field keeps focus while it does.
  const heading = useFocusOnNavigate(true);
  const location = useLocation();
  const viewer = useViewer();
  const grid = useRef<PosterGridHandle>(null);
  const [attempt, setAttempt] = useState(0);
  const navigationType = useNavigationType();
  const query = cleanQuery(readSearchQuery(location.search));
  // Opened by the first key typed in the bar: that key waits for the ones after it, as every key does.
  const typed = navigationType === "PUSH" && (location.state as { typed?: unknown } | null)?.typed === true;
  const settled = useSettledQuery(query, typed);
  const { list, loader, of } = useSearchResults(settled, attempt, viewer.historyOf);
  const announcement = useAnnouncement(list, of, attempt);
  const waiting = list.status === "loading" && list.earlier.length === 0;
  const patient = usePatience(waiting && `${settled} ${attempt}`);

  function searchAgain() {
    // Try again goes as the search starts over: focus waits on the heading meanwhile.
    if (document.activeElement?.closest(".browse__state")) heading.current?.focus({ preventScroll: true });
    setAttempt((count) => count + 1);
  }

  // A page the server says is out of date can't be asked for again: the search starts over.
  function retryPage() {
    const pageProblem = list.status === "ready" ? list.pageProblem : undefined;
    if (pageProblem?.status === "refused" && pageProblem.action === "reload") return searchAgain();
    loader?.retry();
  }

  let titles: readonly DisplayTitle[] = [];
  if (list.status === "ready") titles = list.titles;
  if (list.status === "loading") titles = list.earlier;
  const problem = list.status === "refused" || list.status === "failed" ? list : undefined;
  const ready = list.status === "ready" ? list : undefined;
  const nothingFound = ready !== undefined && ready.titles.length === 0;

  return (
    <div className="search">
      <div className="browse__head">
        <h1 className={settled ? "page-heading" : "page-heading search__heading--idle"} tabIndex={-1} ref={heading}>
          {settled ? words["search.heading"]({ query: settled }) : words["nav.search"]()}
        </h1>
      </div>
      <span className="visually-hidden" role="status">{announcement}</span>
      {list.status === "idle" && !query && <p className="search__hint">{words["search.hint"]()}</p>}
      {problem && <ListProblem problem={problem} failed={words["search.failed"]()} onRetry={searchAgain} />}
      {patient && <ListPlaceholders />}
      {(titles.length > 0 || nothingFound) && (
        <PosterGrid
          ref={grid}
          titles={titles}
          kind="search"
          emptyMessage={words["search.noMatches"]({ query: of })}
          emptyBody={words["search.noMatchesBody"]()}
          onRange={loader?.reach}
          watchControls={false}
        />
      )}
      {ready && !ready.complete && !ready.pageProblem && <ListPlaceholders count={6} />}
      {ready?.pageProblem && (
        <ListProblem problem={ready.pageProblem} failed={words["search.failed"]()} onRetry={retryPage} placement="end" />
      )}
      {((list.status === "idle" && !query) || nothingFound) && <FaintWordmark />}
    </div>
  );
}
