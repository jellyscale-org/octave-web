import {
  createContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Link, useMatch } from "react-router";
import { stateSearch, type BrowseKind } from "../data/browse.ts";
import { searchOffered } from "../data/search.ts";
import type { Preferences } from "../data/preferences.ts";
import { useViewer } from "../data/viewer.tsx";
import { useWho } from "../data/who.ts";
import { leaveSideways } from "../player/sideways.ts";
import { AccountButton, useAccountMenu, WithOthersLine } from "./AccountMenu.tsx";
import { askAheadEvents } from "./askAheadEvents.ts";
import { focusControl } from "./browseLayout.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { SearchBox } from "./SearchBox.tsx";
import { ShortcutList } from "./Shortcuts.tsx";
import { isPlainSingleKey } from "./singleKey.ts";
import { MainLink, useTabBar } from "./TabBar.tsx";

interface ShellProps {
  children: ReactNode;
  mainRef: RefObject<HTMLElement | null>;
}

export type StageKind = "film" | "show";

interface StagePresence {
  setPresent: (present: boolean) => void;
  setKind: (kind: StageKind | null) => void;
}

// A stage reports itself while mounted, so the bar rides over a stage wherever one is drawn and stays in flow on a page with none.
export const StagePresenceContext = createContext<StagePresence | null>(null);

// The page keeps what has focus clear of the header, whose height changes as it wraps. It is measured as the header
// is attached, which comes before the page's own layout effects, so a page that sizes itself by it, such as the
// letter index, is right in its first frame.
function measureHeader(element: HTMLElement | null) {
  if (!element) return;
  const root = document.documentElement;
  const measure = () => root.style.setProperty("--header-block-size", `${element.getBoundingClientRect().height}px`);
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  return () => {
    observer.disconnect();
    root.style.removeProperty("--header-block-size");
  };
}

function browseAddress(kind: BrowseKind, preferences: Readonly<Preferences>) {
  return { pathname: `/${kind}`, search: stateSearch({ sort: preferences[`${kind}Sort`], filters: [] }) };
}

export function Shell({ children, mainRef }: ShellProps) {
  const viewer = useViewer();
  const account = useAccountMenu(useWho().chosen);
  // Routes are matched the way the router matches them, case included, never by string prefixes.
  const onFilms = useMatch("/films") !== null;
  const onShows = useMatch("/shows") !== null;
  const onSearch = useMatch("/search") !== null;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutOpener = useRef<HTMLElement | null>(null);
  const shortcutDone = useRef<HTMLButtonElement>(null);
  let skipWord: "nav.skipToFilms" | "nav.skipToShows" | null = null;
  if (onFilms) skipWord = "nav.skipToFilms";
  if (onShows) skipWord = "nav.skipToShows";

  // The player fills the window and answers its own single keys.
  const onPlayer = useMatch("/watch/:titleId") !== null;
  // The bar rides over a stage while one is mounted, in flow everywhere else.
  const [stagePresent, setStagePresent] = useState(false);
  const [stageKind, setStageKind] = useState<StageKind | null>(null);
  const stagePresence = useMemo<StagePresence>(() => ({ setPresent: setStagePresent, setKind: setStageKind }), []);
  const overStage = stagePresent;
  const titleMatch = useMatch("/title/:titleId");
  const seasonMatch = useMatch("/title/:titleId/season/:seasonId");
  const onTitle = titleMatch !== null || seasonMatch !== null;
  const filmsCurrent = onTitle && stageKind === "film";
  const showsCurrent = onTitle && stageKind === "show";
  const homeCurrent = useMatch({ path: "/", end: true }) !== null;
  const tabBar = useTabBar();
  let currentTab: "home" | "films" | "shows" | "search" | null = null;
  if (homeCurrent) currentTab = "home";
  if (onFilms || filmsCurrent) currentTab = "films";
  if (onShows || showsCurrent) currentTab = "shows";
  if (onSearch) currentTab = "search";

  useLayoutEffect(() => {
    if (!viewer.preferences.singleKeys || onPlayer) return;
    function showShortcuts(event: KeyboardEvent) {
      if (!isPlainSingleKey(event, "?")) return;
      event.preventDefault();
      shortcutOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setShortcutsOpen(true);
    }
    document.addEventListener("keydown", showShortcuts);
    return () => document.removeEventListener("keydown", showShortcuts);
  }, [viewer.preferences.singleKeys, onPlayer]);

  // Off the player, a phone undoes the full screen and the landscape lock that Play asked for. The route decides, not
  // the player's own unmounting, which also happens between one episode and the next.
  useEffect(() => {
    if (!onPlayer) leaveSideways();
  }, [onPlayer]);

  useLayoutEffect(() => {
    if (shortcutsOpen) shortcutDone.current?.focus();
  }, [shortcutsOpen]);

  function closeShortcuts() {
    setShortcutsOpen(false);
    shortcutOpener.current?.focus({ preventScroll: true });
  }

  function onShortcutSheetKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeShortcuts();
      return;
    }
    if (event.key !== "Tab") return;
    event.preventDefault();
    shortcutDone.current?.focus();
  }

  // The player fills the window with its own Back; a header behind it would only take focus out of sight.
  if (onPlayer) {
    return (
      <StagePresenceContext.Provider value={stagePresence}>
        <main className="main" id="content" tabIndex={-1} ref={mainRef}>{children}</main>
      </StagePresenceContext.Provider>
    );
  }

  return (
    <StagePresenceContext.Provider value={stagePresence}>
      <a
        className="skip-link"
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        {words["nav.skipToContent"]()}
      </a>
      {skipWord && (
        <a
          className="skip-link"
          href="#browse-grid"
          onClick={(event) => {
            event.preventDefault();
            document.getElementById("browse-grid")?.focus();
          }}
        >
          {words[skipWord]()}
        </a>
      )}
      {/* The grid keeps loading as it scrolls, so nothing after it is reliably reached by tabbing past it. */}
      {skipWord && (
        <a
          className="skip-link"
          href="#browse-letters"
          onClick={(event) => {
            event.preventDefault();
            focusControl("jump");
          }}
        >
          {words["nav.skipToLetters"]()}
        </a>
      )}
      {/* Under 600 px the links float as the tab bar, Search among them; each part keeps its place in the bar, so what
          has focus keeps it as the window crosses that width. */}
      <header className={overStage ? "header header--over-stage" : "header"} ref={measureHeader}>
        {/* The wordmark's mask would clip the link's own ring; the wrapper carries it whole. */}
        {!tabBar && (
          <span className="header__brandwrap">
            <Link className="header__brand" to="/" aria-label="Octave" />
          </span>
        )}
        <nav className="header__nav" aria-label={words["nav.main"]()}>
          <MainLink to="/" name={words["nav.home"]()} current={currentTab === "home"} tabBar={tabBar} icon="home" currentIcon="home-fill" />
          <MainLink to={browseAddress("films", viewer.preferences)} name={words["nav.films"]()} current={currentTab === "films"} tabBar={tabBar} icon="film" currentIcon="film-fill" />
          <MainLink to={browseAddress("shows", viewer.preferences)} name={words["nav.shows"]()} current={currentTab === "shows"} tabBar={tabBar} icon="show" currentIcon="show-fill" />
          {tabBar && <MainLink to="/search" name={words["nav.search"]()} current={onSearch} tabBar icon="search" currentIcon="search-fill" />}
        </nav>
        <div className="header__end">
          {(onSearch || (searchOffered && !tabBar)) && <SearchBox />}
          {!onSearch && !tabBar && (
            <Link className="icon-button header__search-link" to="/search" aria-label={words["nav.search"]()} title={words["nav.search"]()}>
              <Icon name="search" />
            </Link>
          )}
          {/* Under 600 px the account is in Home's corner only. */}
          {(!tabBar || homeCurrent) && account && <AccountButton account={account} />}
          {(!tabBar || homeCurrent) && !account && (
            <Link className="icon-button header__account" to="/settings/keyboard" aria-label={words["nav.account"]()} title={words["nav.account"]()}>
              <Icon name="account" />
            </Link>
          )}
        </div>
        {account && <WithOthersLine account={account} canOpen={!account.sheet || homeCurrent} />}
      </header>
      <main className="main" id="content" tabIndex={-1} ref={mainRef} {...askAheadEvents}>
        {children}
      </main>
      {account?.layer}
      {shortcutsOpen && (
        <div
          className="sheet-scrim"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeShortcuts();
          }}
        >
          <div
            className="sheet sheet--shortcuts"
            role="dialog"
            aria-modal="true"
            aria-labelledby="shortcut-sheet-title"
            onKeyDown={onShortcutSheetKeyDown}
          >
            <h2 className="sheet__title" id="shortcut-sheet-title">{words["heading.shortcuts"]()}</h2>
            <ShortcutList />
            <div className="sheet__actions">
              <button className="button button--primary" type="button" ref={shortcutDone} onClick={closeShortcuts}>
                {words["action.done"]()}
              </button>
            </div>
          </div>
        </div>
      )}
    </StagePresenceContext.Provider>
  );
}
