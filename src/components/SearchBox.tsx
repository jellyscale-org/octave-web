import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link, useLocation, useMatch, useNavigate, useNavigationType } from "react-router";
import { liveSearchQuery, queryLimit, readSearchQuery, searchAddress } from "../data/search.ts";
import { searchNow } from "../data/searchResults.ts";
import { words } from "../words.ts";
import { Icon, type IconName } from "./Icons.tsx";
import { tabAddress, tabBehind, useGoBack } from "./goBack.ts";
import type { Tab } from "./openedFrom.ts";

const fieldId = "search-field";

// The search field, wherever it is on the page.
export function focusSearchField(): boolean {
  const field = document.getElementById(fieldId);
  field?.focus();
  return field !== null;
}

// The search box: in the top bar on every page at 600 px and wider, and at the window's foot on the search page below
// that. What is typed is in the address at once; the results page searches once typing pauses, or at once on Enter.
export function SearchBox({ atFoot = false }: { atFoot?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const field = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  // Matched as the router matches, so any address it accepts for this screen fills and drives the field.
  const onResults = useMatch("/search") !== null;
  const routeQuery = readSearchQuery(location.search);
  const [query, setQuery] = useState(() => (onResults ? routeQuery : ""));

  useEffect(() => {
    // The address shows a keystroke at once; this screen can read it a draw later, so the field takes the newest one,
    // never an older one that would take the letter just typed back.
    if (onResults) setQuery(liveSearchQuery(window.location.hash));
  }, [onResults, routeQuery]);

  // Opening Search below 600 px puts the viewer in its field; coming back to it by Back leaves focus on the result.
  useEffect(() => {
    if (atFoot && navigationType !== "POP") field.current?.focus();
  }, [atFoot, navigationType]);

  // The first letter typed anywhere opens the results; each one after changes them in place.
  function writeQuery(next: string) {
    setQuery(next);
    if (!onResults && !next) return;
    navigate({ pathname: "/search", search: searchAddress(next) }, { replace: onResults });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing.current) return;
    if (!onResults) navigate({ pathname: "/search", search: searchAddress(query) });
    searchNow();
    // A touch screen's keyboard closes, as its search key promises; a keyboard keeps its focus where it is.
    if (window.matchMedia("(hover: none)").matches) field.current?.blur();
  }

  function clear() {
    writeQuery("");
    field.current?.focus();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || composing.current) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    if (event.key !== "Escape" || !query) return;
    event.preventDefault();
    writeQuery("");
  }

  return (
    <form className={atFoot ? "header__search header__search--foot" : "header__search"} role="search" onSubmit={submit}>
      <Icon name="search" />
      <label className="visually-hidden" htmlFor={fieldId}>{words["search.fieldLabel"]()}</label>
      <input
        id={fieldId}
        ref={field}
        type="search"
        name="q"
        autoComplete="off"
        enterKeyHint="search"
        maxLength={queryLimit}
        placeholder={words["search.fieldLabel"]()}
        value={query}
        onChange={(event) => writeQuery(event.target.value)}
        onKeyDown={onKeyDown}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; }}
      />
      {query && (
        <button className="icon-button" type="button" aria-label={words["search.clear"]()} title={words["search.clear"]()} onClick={clear}>
          <Icon name="close" />
        </button>
      )}
    </form>
  );
}

// Below 600 px, Search is its own round button beside the tab bar.
export function SearchButton() {
  return (
    <Link className="icon-button tab-bar__round tab-bar__search" to="/search" aria-label={words["nav.search"]()} title={words["nav.search"]()}>
      <Icon name="search" />
    </Link>
  );
}

const tabIcons: Record<Tab, IconName> = { home: "home", films: "film", shows: "show" };

// On the search page below 600 px the tabs shrink into one round button, the tab the viewer came from, that returns
// there: by Back when that tab is the entry before, so it opens where it was left.
export function BackToTab() {
  const [behind] = useState(tabBehind);
  const tab = behind ?? "home";
  const goBack = useGoBack(tabAddress(tab));
  const name = words["action.backToTitle"]({ title: words[`nav.${tab}`]() });
  return (
    <Link
      className="icon-button tab-bar__round tab-bar__back"
      to={tabAddress(tab)}
      aria-label={name}
      title={name}
      onClick={behind === undefined ? undefined : goBack}
    >
      <Icon name={tabIcons[tab]} />
    </Link>
  );
}
