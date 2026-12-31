import {
  createContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Link, useMatch, useNavigate } from "react-router";
import { sortSearch, type BrowseKind } from "../data/browse.ts";
import type { BrowseChoices } from "../data/preferences.ts";
import { forgetUnwatchedList } from "../data/useServerList.ts";
import { useViewer } from "../data/viewer.tsx";
import { useCurrentPerson } from "../data/people.ts";
import { leaveSideways } from "../player/sideways.ts";
import { checkElsewhere } from "../signIn/profiles.ts";
import { AccountButton, useAccountMenu } from "./AccountMenu.tsx";
import { askAheadEvents } from "./askAheadEvents.ts";
import { focusControl } from "./browseLayout.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { BackToTab, focusSearchField, SearchBox, SearchButton } from "./SearchBox.tsx";
import { ShortcutsDialog } from "./ShortcutsDialog.tsx";
import { isPlainSingleKey } from "./singleKey.ts";
import type { Tab } from "./openedFrom.ts";
import { fitTabNames, MainLink, PersonTab, useTabBar } from "./TabBar.tsx";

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

// Below 600 px on the search page, the tabs give way to the field at the window's foot.
function headerClass(overStage: boolean, searching: boolean): string {
  let name = "header";
  if (overStage) name += " header--over-stage";
  if (searching) name += " header--searching";
  return name;
}

function browseAddress(kind: BrowseKind, choices: Readonly<BrowseChoices>) {
  return { pathname: `/${kind}`, search: sortSearch(choices[`${kind}Sort`]) };
}

export function Shell({ children, mainRef }: ShellProps) {
  const viewer = useViewer();
  const navigate = useNavigate();
  const person = useCurrentPerson();
  const account = useAccountMenu(person);
  // Routes are matched the way the router matches them, case included, never by string prefixes.
  const onFilms = useMatch("/films") !== null;
  const onShows = useMatch("/shows") !== null;
  const onSearch = useMatch("/search") !== null;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutOpener = useRef<HTMLElement | null>(null);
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
  const onPerson = useMatch("/account") !== null;
  const onSettings = useMatch("/settings") !== null;
  const onProfiles = useMatch("/profiles") !== null;
  const tabBar = useTabBar();
  // Search is no tab and no link of its own: where it is open, no tab is the current page.
  let currentTab: Tab | null = null;
  if (homeCurrent) currentTab = "home";
  if (onFilms || filmsCurrent) currentTab = "films";
  if (onShows || showsCurrent) currentTab = "shows";
  if (onPerson || onSettings || onProfiles) currentTab = "account";

  // "/" puts the viewer in the search field from anywhere; below 600 px, where the field is on the search page only,
  // it opens that page.
  useLayoutEffect(() => {
    if (!viewer.preferences.singleKeys || onPlayer) return;
    function focusSearch(event: KeyboardEvent) {
      if (!isPlainSingleKey(event, "/")) return;
      event.preventDefault();
      if (!focusSearchField()) navigate("/search");
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, [viewer.preferences.singleKeys, onPlayer, navigate]);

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
  // A playback keeps its profile: leaving it is when this tab asks whether another switched the browser meanwhile.
  const wasOnPlayer = useRef(onPlayer);
  useEffect(() => {
    if (onPlayer) {
      wasOnPlayer.current = true;
      return;
    }
    leaveSideways();
    if (wasOnPlayer.current) void checkElsewhere();
    wasOnPlayer.current = false;
  }, [onPlayer]);

  // Only coming back from a title's page finds a list of titles not watched yet as it was left.
  const onTitlePages = onTitle || onPlayer;
  useEffect(() => {
    if (onTitlePages) return;
    if (!onFilms) forgetUnwatchedList("films");
    if (!onShows) forgetUnwatchedList("shows");
  }, [onTitlePages, onFilms, onShows]);

  function closeShortcuts() {
    // Unmount first: a modal dialog still open would refuse focus outside itself.
    flushSync(() => setShortcutsOpen(false));
    shortcutOpener.current?.focus({ preventScroll: true });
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
      {/* Under 600 px the links float as the tab bar; each part keeps its place in the bar, so what has focus keeps it as
          the window crosses that width. */}
      <header className={headerClass(overStage, tabBar && onSearch)} ref={measureHeader}>
        {/* The wordmark's mask would clip the link's own ring; the wrapper carries it whole. */}
        {!tabBar && (
          <span className="header__brandwrap">
            <Link className="header__brand" to="/" aria-label="Octave" />
          </span>
        )}
        <nav className="header__nav" aria-label={words["nav.main"]()} ref={fitTabNames}>
          <MainLink to="/" name={words["nav.home"]()} current={currentTab === "home"} tabBar={tabBar} icon="home" currentIcon="home-fill" focusKey="nav/home" />
          <MainLink to={browseAddress("films", viewer.choices)} name={words["nav.films"]()} current={currentTab === "films"} tabBar={tabBar} icon="film" currentIcon="film-fill" focusKey="nav/films" />
          <MainLink to={browseAddress("shows", viewer.choices)} name={words["nav.shows"]()} current={currentTab === "shows"} tabBar={tabBar} icon="show" currentIcon="show-fill" focusKey="nav/shows" />
          {tabBar && <PersonTab person={person} current={currentTab === "account"} />}
        </nav>
        {tabBar && onSearch && <BackToTab />}
        {tabBar && !onSearch && <SearchButton />}
        {tabBar && onSearch && <SearchBox atFoot />}
        <div className="header__end">
          {!tabBar && <SearchBox />}
          {/* Under 600 px the person's tab stands in for the account button. */}
          {!tabBar && account && <AccountButton account={account} />}
          {!tabBar && !account && (
            <Link className="icon-button header__account" to="/settings" aria-label={words["nav.account"]()} title={words["nav.account"]()}>
              <Icon name="account" />
            </Link>
          )}
        </div>
      </header>
      <main className="main" id="content" tabIndex={-1} ref={mainRef} {...askAheadEvents}>
        {children}
      </main>
      {account?.layer}
      {shortcutsOpen && (
        <ShortcutsDialog
          singleKeysOn={viewer.preferences.singleKeys}
          skipSeconds={viewer.preferences.skipStep}
          onClose={closeShortcuts}
        />
      )}
    </StagePresenceContext.Provider>
  );
}
