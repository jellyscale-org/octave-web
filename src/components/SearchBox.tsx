import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link, useLocation, useMatch, useNavigate, useNavigationType } from "react-router";
import { liveSearchQuery, queryLimit, readSearchQuery, searchAddress } from "../data/search.ts";
import { searchNow } from "../data/searchResults.ts";
import { useCurrentPerson } from "../data/people.ts";
import { words } from "../words.ts";
import { Icon, type IconName } from "./Icons.tsx";
import { tabAddress, tabBehind, tabWord, useGoBack } from "./goBack.ts";
import type { Tab } from "./openedFrom.ts";
import { PersonDisc } from "./TabBar.tsx";

const fieldId = "search-field";
// The results page opened by the first key typed: it waits for the keys after it.
const typedState = { typed: true };

// The search field, wherever it is on the page.
export function focusSearchField(): boolean {
  const field = document.getElementById(fieldId);
  field?.focus();
  return field !== null;
}

// How far the on-screen keyboard reaches over the window's foot while `watching`, in CSS px; 0 with no keyboard. The
// fixed field sits in the layout viewport, and the keyboard shrinks only the visual one, so the field would sit under
// the keyboard if nothing lifted it.
function useKeyboardReach(watching: boolean): number {
  const [reach, setReach] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!watching || !view) return;
    const measure = () => setReach(Math.max(0, Math.round(document.documentElement.clientHeight - view.offsetTop - view.height)));
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, [watching]);
  return watching ? reach : 0;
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
  const [focused, setFocused] = useState(false);
  // Below 600 px, while the keyboard is open, the field rides just above it with Close beside it.
  const keyboardReach = useKeyboardReach(atFoot && focused);
  const typing = keyboardReach > 0;

  useEffect(() => {
    // The address shows a keystroke at once; this screen can read it a draw later, so the field takes the newest one,
    // never an older one that would take the letter just typed back. Away from the results the box is empty, so the
    // next search starts afresh; Back to the results brings their query back.
    setQuery(onResults ? liveSearchQuery(window.location.hash) : "");
  }, [onResults, routeQuery]);

  // Opening Search below 600 px puts the viewer in its field; coming back to it by Back leaves focus on the result.
  useEffect(() => {
    if (atFoot && navigationType !== "POP") field.current?.focus();
  }, [atFoot, navigationType]);

  // The first letter typed anywhere opens the results; each one after changes them in place.
  function writeQuery(next: string) {
    setQuery(next);
    if (!onResults && !next) return;
    navigate({ pathname: "/search", search: searchAddress(next) }, onResults ? { replace: true } : { state: typedState });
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

  let className = atFoot ? "header__search header__search--foot" : "header__search";
  if (typing) className += " header__search--typing";

  return (
    <form
      className={className}
      role="search"
      onSubmit={submit}
      onFocus={() => setFocused(true)}
      onBlur={(event) => setFocused(event.currentTarget.contains(event.relatedTarget))}
      style={typing ? ({ "--keyboard-reach": `${keyboardReach}px` } as CSSProperties) : undefined}
    >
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
      {typing && (
        // Closes the keyboard and keeps the query; focus stays in the field until then, so the press lands here.
        <button
          className="icon-button header__search-close"
          type="button"
          aria-label={words["action.close"]()}
          title={words["action.close"]()}
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            field.current?.blur();
            event.currentTarget.blur();
          }}
        >
          <Icon name="close" />
        </button>
      )}
    </form>
  );
}

// Below 600 px, Search is its own round button beside the tab bar.
export function SearchButton() {
  return (
    <Link className="icon-button tab-bar__round tab-bar__search" to="/search" data-focus-key="nav/search" aria-label={words["nav.search"]()} title={words["nav.search"]()}>
      <Icon name="search" />
    </Link>
  );
}

const tabIcons: Record<Exclude<Tab, "account">, IconName> = { home: "home", films: "film", shows: "show" };

// On the search page below 600 px the tabs shrink into one round button, the tab the viewer came from, that returns
// there: by Back when that tab is the entry before, so it opens where it was left.
export function BackToTab() {
  const [behind] = useState(tabBehind);
  const tab = behind ?? "home";
  const goBack = useGoBack(tabAddress(tab));
  const person = useCurrentPerson();
  const name = words["action.backToTitle"]({ title: tabWord(tab) });
  return (
    <Link
      className="icon-button tab-bar__round tab-bar__back"
      to={tabAddress(tab)}
      aria-label={name}
      title={name}
      onClick={behind === undefined ? undefined : goBack}
    >
      {tab === "account" ? <PersonDisc person={person} /> : <Icon name={tabIcons[tab]} />}
    </Link>
  );
}
