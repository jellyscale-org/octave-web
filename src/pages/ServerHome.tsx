import { useEffect, useRef, useState, type ReactNode } from "react";
import { LeadPlaceholder, WideTrackPlaceholder } from "../components/HomePlaceholders.tsx";
import { Lead } from "../components/Lead.tsx";
import { canRetry, ListProblem, refusalWords } from "../components/ListStates.tsx";
import { TitleRow } from "../components/TitleRow.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { useFocusAfterLeaving } from "../components/useFocusAfterLeaving.ts";
import type { BrowseKind } from "../data/browse.ts";
import { useContinueWatching, type ContinueShelf } from "../data/continueWatching.ts";
import { cardKey, type DisplayTitle } from "../data/display.ts";
import { useNewest, type NewestShelf } from "../data/serverHome.ts";
import type { ListProblem as Problem } from "../data/serverLists.ts";
import { useGenreRows } from "../data/serverGenreRows.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";

interface Row {
  kind: BrowseKind;
  shelf: NewestShelf;
}

function isProblem(shelf: NewestShelf | ContinueShelf): shelf is Problem {
  return shelf.status === "refused" || shelf.status === "failed";
}

interface ContinueProps {
  shelf: ContinueShelf;
  // Try again was pressed, so focus follows the answer.
  retried: boolean;
  onRetry: () => void;
  // Try again's answer is in, and focus has followed it.
  onSettled: () => void;
}

interface ContinueRowProps extends ContinueProps {
  onAccepted: (title: DisplayTitle) => void;
}

const noTitles: readonly DisplayTitle[] = [];

// A row that isn't showing its cards: its heading, with what stands in their place.
function RowWithHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section className="shelf shelf--wide" aria-labelledby={`row-${id}`}>
      <div className="shelf__head">
        <h2 className="shelf__heading" id={`row-${id}`} tabIndex={-1}>{words["heading.continueWatching"]()}</h2>
      </div>
      {children}
    </section>
  );
}

// The titles after the lead's, as the first row; the row's error and Try again in its place; or, with nothing to
// continue, no row at all.
function ContinueRow({ shelf, retried, onRetry, onSettled, onAccepted }: ContinueRowProps) {
  const id = "continue-watching";

  // Try again goes as the row asks again, so focus waits on the row's heading. The first answer moves it on: to the
  // lead's Resume, or to Home's heading when there is nothing to continue. Later pages leave it where it is.
  const continued = shelf.status === "ready" && shelf.titles.length > 0;
  useEffect(() => {
    if (!retried) return;
    if (shelf.status === "loading") return document.getElementById(`row-${id}`)?.focus();
    if (shelf.status === "ready") {
      const resume = continued ? document.querySelector<HTMLElement>("[data-focus-key='lead/resume']") : null;
      (resume ?? document.querySelector<HTMLElement>(".home h1"))?.focus();
    }
    onSettled();
    // Only the status: a later page of the same answer moves nothing.
  }, [retried, shelf.status]);

  if (shelf.status === "loading") return retried ? <RowWithHeading id={id}><WideTrackPlaceholder /></RowWithHeading> : null;
  if (isProblem(shelf)) {
    return (
      <RowWithHeading id={id}>
        <div className="home__problem">
          <ListProblem problem={shelf} failed={words["error.loadContinue"]()} onRetry={onRetry} placement="end" onHome />
        </div>
      </RowWithHeading>
    );
  }
  const titles = shelf.titles.slice(1);
  if (titles.length === 0) return null;
  return <TitleRow row={{ id, heading: "heading.continueWatching", layout: "wide", titles }} onAccepted={onAccepted} />;
}

// Every row failed: the reason's words as a screen, with Try again, which takes focus.
function HomeProblem({ problems, onRetry }: { problems: readonly Problem[]; onRetry: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const refused = problems.find((problem) => problem.status === "refused");
  const shown = refused ?? { status: "failed" as const };
  const { title, body } = refused ? refusalWords(refused.reason, refused.action) : refusalWords("failed", "retry");
  const retry = canRetry(shown);

  useEffect(() => {
    (button.current ?? message.current)?.focus();
  }, []);

  return (
    <div className="home__empty" role="alert" tabIndex={-1} ref={message}>
      <h2 className="home__empty-title">{title}</h2>
      <p className="home__empty-body">{body}</p>
      {retry && (
        <button className="button button--secondary home__retry" type="button" ref={button} onClick={onRetry}>
          {words["action.tryAgain"]()}
        </button>
      )}
    </div>
  );
}

function EmptyLibrary() {
  return (
    <div className="home__empty">
      <h2 className="home__empty-title">{words["empty.libraryTitle"]()}</h2>
      <p className="home__empty-body">{words["empty.libraryBody"]()}</p>
    </div>
  );
}

// Rows of unwatched titles by genre, each added at the page's foot when it is ready.
function GenreRows({ profile, continued }: { profile: string; continued: readonly DisplayTitle[] | undefined }) {
  return useGenreRows(profile, continued).map((row) => <TitleRow key={row.id} row={row} />);
}

interface RowsProps {
  // Whose genre rows these are, when someone is signed in.
  profile: string | null;
  rows: readonly Row[];
  continueRow: ContinueProps;
  onRetryAll: () => void;
}

// The contract has no date added on a title and no single recently-added list, so the two lists it offers, each already
// newest first, are interleaved: the newest film, the newest show, the next film, the next show.
function interleave(films: readonly DisplayTitle[], shows: readonly DisplayTitle[]): DisplayTitle[] {
  const merged: DisplayTitle[] = [];
  for (let index = 0; index < Math.max(films.length, shows.length); index += 1) {
    const film = films[index];
    const show = shows[index];
    if (film) merged.push(film);
    if (show) merged.push(show);
  }
  return merged;
}

function titlesOf(rows: readonly Row[], kind: BrowseKind): readonly DisplayTitle[] {
  const shelf = rows.find((row) => row.kind === kind)?.shelf;
  return shelf?.status === "ready" ? shelf.titles : [];
}

function Rows({ profile, rows, continueRow, onRetryAll }: RowsProps) {
  const shelves = rows.map((row) => row.shelf);
  const problems = [continueRow.shelf, ...shelves].filter(isProblem);
  // Continue watching asked again by its own Try again waits in its row, under the lead already shown.
  const continueWaits = continueRow.shelf.status === "loading" && !continueRow.retried;
  const toContinue = continueRow.shelf.status === "ready" ? continueRow.shelf.titles : noTitles;
  const [continued] = toContinue;
  const onAccepted = useFocusAfterLeaving(toContinue);
  // Films and shows both failing, with nothing to continue, gives the reason's words as the screen, with Try again,
  // which takes focus.
  if (shelves.every(isProblem) && !continued && !continueWaits) return <HomeProblem problems={problems} onRetry={onRetryAll} />;
  // The loading words stay first in every form, so React keeps the one element and a screen reader says them once.
  const loadingWords = <p className="visually-hidden" role="status">{words["state.loading"]()}</p>;
  if (continueWaits || shelves.some((shelf) => shelf.status === "loading")) {
    // The lead's place is held while the lists answer, so the page never moves when the lead lands.
    return (
      <>
        {loadingWords}
        <LeadPlaceholder />
      </>
    );
  }
  // Home leads with the first title to continue, then Continue watching's row and Recently added: the newest titles
  // across films and shows. With nothing to continue, the newest title leads and leaves Recently added. A list that
  // fails leaves the others' titles standing, with its own words and Try again in its place.
  const merged = interleave(titlesOf(rows, "films"), titlesOf(rows, "shows"));
  const lead = continued ?? merged[0];
  const rest = continued ? merged : merged.slice(1);
  const failed = rows.find((row): row is Row & { shelf: Problem } => isProblem(row.shelf));
  return (
    <>
      {/* Another title leads as a lead of its own, so focus never stays on a button that changed its title. */}
      {lead && <Lead key={cardKey(lead)} title={lead} onAccepted={() => onAccepted(lead)} />}
      <div className="home__rows">
        <ContinueRow {...continueRow} onAccepted={onAccepted} />
        {rest.length > 0 && (
          <TitleRow row={{ id: "recently-added", heading: "heading.recentlyAdded", layout: "poster", titles: rest }} />
        )}
        {/* Never beside a message: not over an empty library, nor with a list that failed. */}
        {profile !== null && merged.length > 0 && !failed && (
          <GenreRows profile={profile} continued={continueRow.shelf.status === "loading" ? undefined : toContinue} />
        )}
      </div>
      {merged.length === 0 && !shelves.every(isProblem) && <EmptyLibrary />}
      {failed && (
        <div className="home__problem">
          <ListProblem
            problem={failed.shelf}
            failed={words[failed.kind === "films" ? "error.loadFilms" : "error.loadShows"]()}
            onRetry={onRetryAll}
            placement="end"
            onHome
          />
        </div>
      )}
    </>
  );
}

// Home for a signed-in server: only what the server can answer, never a sample. Continue watching is the profile's
// own, and shows only while their history may.
export function ServerHome() {
  const heading = useFocusOnNavigate();
  const viewer = useViewer();
  const [continueAttempt, setContinueAttempt] = useState(0);
  // The person and the attempt Try again asked for: whoever's list is asked for next isn't one it asked for.
  const [continueRetried, setContinueRetried] = useState<string>();
  const [filmAttempt, setFilmAttempt] = useState(0);
  const [showAttempt, setShowAttempt] = useState(0);
  const continueAsk = (attempt: number) => `${viewer.historyOf ?? ""} ${attempt}`;
  const retryAll = () => {
    setContinueRetried(undefined);
    for (const setAttempt of [setContinueAttempt, setFilmAttempt, setShowAttempt]) setAttempt((count) => count + 1);
  };
  const continueRow: ContinueProps = {
    shelf: useContinueWatching(viewer.historyOf, continueAttempt),
    retried: viewer.historyOf !== null && continueRetried === continueAsk(continueAttempt),
    onRetry: () => {
      setContinueRetried(continueAsk(continueAttempt + 1));
      setContinueAttempt(continueAttempt + 1);
    },
    onSettled: () => setContinueRetried(undefined),
  };
  const rows: Row[] = [
    { kind: "films", shelf: useNewest("films", filmAttempt) },
    { kind: "shows", shelf: useNewest("shows", showAttempt) },
  ];

  return (
    <div className="home">
      <h1 className="visually-hidden" tabIndex={-1} ref={heading}>{words["heading.home"]()}</h1>
      <Rows profile={viewer.historyOf} rows={rows} continueRow={continueRow} onRetryAll={retryAll} />
    </div>
  );
}
