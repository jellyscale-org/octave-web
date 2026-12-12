import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useLocation, useMatch, useNavigate } from "react-router";
import type { DisplayTitle } from "../data/display.ts";
import {
  filterSearchTitles,
  lastSearchNotWatched,
  liveSearchState,
  readSearchState,
  rememberSearchNotWatched,
  searchAddress,
  searchOffered,
  searchTitles,
} from "../data/search.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { Picture } from "./Picture.tsx";
import { isPlainSingleKey } from "./singleKey.ts";

const suggestionLimit = 6;

function kindWord(title: DisplayTitle): string {
  return words[title.kind === "film" ? "kind.film" : "kind.show"]();
}

export function SearchBox() {
  const location = useLocation();
  const navigate = useNavigate();
  const viewer = useViewer();
  const list = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  // Matched as the router matches, so any address it accepts for this screen fills and drives the field.
  const onResults = useMatch("/search") !== null;
  const [query, setQuery] = useState(() => onResults ? readSearchState(location.search).query : "");
  const [focused, setFocused] = useState(false);
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(-1);
  const routeState = readSearchState(location.search);
  const filters = onResults ? routeState : { kind: "all" as const, notWatched: lastSearchNotWatched() };
  const matches = useMemo(
    () => filterSearchTitles(searchTitles(query, viewer.historyOf), filters, viewer),
    [query, filters.kind, filters.notWatched, viewer],
  );
  const suggestions = matches.slice(0, suggestionLimit);
  const hasQuery = query.trim().length > 0;
  const recent = viewer.recentSearches;
  const optionCount = hasQuery ? suggestions.length + 1 : recent.length;
  const popupOpen = focused && !closed && optionCount > 0 && (!hasQuery || matches.length > 0);

  useLayoutEffect(() => {
    if (!searchOffered || !viewer.preferences.singleKeys) return;
    function focusSearch(event: KeyboardEvent) {
      if (!isPlainSingleKey(event, "/")) return;
      event.preventDefault();
      field.current?.focus();
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, [viewer.preferences.singleKeys]);

  useEffect(() => {
    // The address shows a keystroke at once; this screen can read it a draw later, so the field takes the newest one,
    // never an older one that would take the letter just typed back.
    if (onResults) setQuery(liveSearchState(window.location.hash).query);
  }, [onResults, routeState.query]);

  useEffect(() => {
    if (onResults) rememberSearchNotWatched(routeState.notWatched);
  }, [onResults, routeState.notWatched]);

  useEffect(() => setActive(-1), [query]);

  useEffect(() => {
    if (!popupOpen || active < 0) return;
    list.current?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [active, popupOpen]);

  function writeQuery(next: string) {
    setQuery(next);
    setClosed(false);
    if (!onResults) return;
    navigate({
      pathname: "/search",
      search: searchAddress({ ...liveSearchState(window.location.hash), query: next }),
    }, { replace: true });
  }

  function openResults(next = query) {
    const trimmed = next.trim();
    if (trimmed) viewer.rememberSearch(trimmed);
    setQuery(trimmed);
    setClosed(true);
    setActive(-1);
    navigate({
      pathname: "/search",
      search: searchAddress({ ...liveSearchState(window.location.hash), query: trimmed }),
    }, { replace: onResults });
  }

  function openTitle(title: DisplayTitle) {
    if (query.trim()) viewer.rememberSearch(query.trim());
    setClosed(true);
    setActive(-1);
    navigate(`/title/${title.id}`);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing.current) return;
    if (!popupOpen || active < 0) {
      openResults();
      return;
    }
    if (hasQuery && active < suggestions.length) {
      const title = suggestions[active];
      if (title) openTitle(title);
      return;
    }
    if (hasQuery) {
      openResults();
      return;
    }
    const recentQuery = recent[active];
    if (recentQuery !== undefined) openResults(recentQuery);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || composing.current) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (optionCount === 0) return;
      setClosed(false);
      setActive((current) => Math.min(current + 1, optionCount - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(current - 1, -1));
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (popupOpen) {
      setClosed(true);
      setActive(-1);
      return;
    }
    if (query) writeQuery("");
  }

  function optionId(index: number): string {
    return `search-option-${index}`;
  }

  return (
    <form className="header__search" role="search" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="search-field">{words["search.fieldLabel"]()}</label>
      <input
        id="search-field"
        ref={field}
        type="search"
        name="q"
        role="combobox"
        autoComplete="off"
        placeholder={words["search.fieldLabel"]()}
        value={query}
        aria-autocomplete="list"
        aria-expanded={popupOpen}
        aria-controls={popupOpen ? "search-suggestions" : undefined}
        aria-activedescendant={popupOpen && active >= 0 ? optionId(active) : undefined}
        onFocus={() => {
          setFocused(true);
          setClosed(false);
        }}
        onBlur={() => {
          setFocused(false);
          setActive(-1);
        }}
        onChange={(event) => writeQuery(event.target.value)}
        onKeyDown={onKeyDown}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; }}
      />
      <button className="icon-button" type="submit" aria-label={words["nav.search"]()} title={words["nav.search"]()}>
        <Icon name="search" />
      </button>
      {popupOpen && (
        <div className="search-popup" onPointerDown={(event) => event.preventDefault()}>
          {!hasQuery && <h2 className="search-popup__heading" id="recent-searches">{words["heading.recentSearches"]()}</h2>}
          <ul
            className="search-popup__list"
            id="search-suggestions"
            role="listbox"
            aria-label={hasQuery ? words["search.suggestions"]() : words["heading.recentSearches"]()}
            ref={list}
          >
            {hasQuery ? (
              <>
                {suggestions.map((title, index) => (
                  <li
                    className="search-suggestion"
                    id={optionId(index)}
                    role="option"
                    aria-selected={active === index}
                    key={title.id}
                    title={title.name}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => openTitle(title)}
                  >
                    <Picture title={title} shape="poster" />
                    <span className="search-suggestion__words">
                      <span className="search-suggestion__title">{title.name}</span>
                      <span className="search-suggestion__meta">
                        <span aria-hidden="true">{kindWord(title)} </span>{title.year || null}
                      </span>
                    </span>
                  </li>
                ))}
                <li
                  className="search-popup__all"
                  id={optionId(suggestions.length)}
                  role="option"
                  aria-selected={active === suggestions.length}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => openResults()}
                >
                  {words["search.allResults"]({ count: matches.length })}
                </li>
              </>
            ) : recent.map((recentQuery, index) => (
              <li
                className="search-popup__recent"
                id={optionId(index)}
                role="option"
                aria-selected={active === index}
                key={recentQuery}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => openResults(recentQuery)}
              >
                {recentQuery}
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
