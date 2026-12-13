import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Icon } from "../components/Icons.tsx";
import { PosterGrid, type PosterGridHandle } from "../components/PosterGrid.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import {
  canFilterUnwatched,
  filterSearchTitles,
  liveSearchState,
  readSearchState,
  searchAddress,
  searchableTitles,
  searchTitles,
  type SearchKind,
  type SearchState,
} from "../data/search.ts";
import { useViewer } from "../data/viewer.tsx";
import { watchControlsOffered } from "../data/browse.ts";
import { words } from "../words.ts";

const kinds: readonly { id: SearchKind; word: "search.filmsAndShows" | "heading.films" | "heading.shows" }[] = [
  { id: "all", word: "search.filmsAndShows" },
  { id: "films", word: "heading.films" },
  { id: "shows", word: "heading.shows" },
];

function ResultAnnouncement({ count, query }: { count: number; query: string }) {
  const [message, setMessage] = useState("");
  const lastAnnouncement = useRef(0);
  useEffect(() => {
    const announce = () => {
      lastAnnouncement.current = Date.now();
      setMessage(words["filter.titleCount"]({ count }));
    };
    const remaining = 1000 - (Date.now() - lastAnnouncement.current);
    if (remaining <= 0) {
      announce();
      return;
    }
    const timer = window.setTimeout(announce, remaining);
    return () => window.clearTimeout(timer);
  }, [count, query]);
  return <span className="visually-hidden" role="status">{message}</span>;
}

export function Search() {
  const heading = useFocusOnNavigate();
  const location = useLocation();
  const navigate = useNavigate();
  const viewer = useViewer();
  const grid = useRef<PosterGridHandle>(null);
  const state = readSearchState(location.search);
  const library = useMemo(() => searchableTitles(viewer.historyOf), [viewer.historyOf]);
  const matches = useMemo(() => searchTitles(state.query, viewer.historyOf), [state.query, viewer.historyOf]);
  const shown = useMemo(() => filterSearchTitles(matches, state, viewer), [matches, state.kind, state.notWatched, viewer]);
  const hasQuery = state.query.trim().length > 0;

  function write(next: Partial<SearchState>) {
    const held = liveSearchState(window.location.hash);
    navigate({ pathname: "/search", search: searchAddress({ ...held, ...next }) }, { replace: true });
  }

  let emptyMessage = words["search.fieldLabel"]();
  let emptyBody: string | undefined;
  if (library.length === 0) {
    emptyMessage = words["empty.libraryTitle"]();
    emptyBody = words["empty.libraryBody"]();
  } else if (hasQuery && shown.length === 0) {
    emptyMessage = words["search.nothingFound"]({ query: state.query.trim() });
    emptyBody = words["search.nothingFoundBody"]();
  }
  const showResults = hasQuery && library.length > 0;

  return (
    <div className="search">
      <div className="browse__head">
        <h1 className="page-heading" tabIndex={-1} ref={heading}>{words["nav.search"]()}</h1>
        {showResults && shown.length > 0 && <p className="browse__count">{words["filter.titleCount"]({ count: shown.length })}</p>}
      </div>
      {showResults && <ResultAnnouncement count={shown.length} query={state.query} />}
      {library.length > 0 && (
        <div className="quick-filters" role="group" aria-label={words["heading.filters"]()}>
          {kinds.map((kind) => (
            <button
              className="chip"
              type="button"
              key={kind.id}
              aria-pressed={state.kind === kind.id}
              onClick={() => write({ kind: kind.id })}
            >
              {state.kind === kind.id && <Icon name="check" />}
              <span>{words[kind.word]()}</span>
            </button>
          ))}
          {watchControlsOffered && canFilterUnwatched(viewer.historyOf) && (
            <button
              className="chip"
              type="button"
              aria-pressed={state.notWatched}
              onClick={() => write({ notWatched: !state.notWatched })}
            >
              {state.notWatched && <Icon name="check" />}
              <span>{words["filter.notWatched"]()}</span>
            </button>
          )}
        </div>
      )}
      <PosterGrid
        ref={grid}
        titles={showResults ? shown : []}
        kind="search"
        emptyMessage={emptyMessage}
        emptyBody={emptyBody}
      />
    </div>
  );
}
