import { useEffect, useRef, useState } from "react";
import { LeadPlaceholder } from "../components/HomePlaceholders.tsx";
import { Lead } from "../components/Lead.tsx";
import { canRetry, ListProblem, refusalWords } from "../components/ListStates.tsx";
import { StraightLine } from "../components/StraightLine.tsx";
import { TitleRow } from "../components/TitleRow.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import type { BrowseKind } from "../data/browse.ts";
import type { DisplayTitle } from "../data/display.ts";
import { useNewest, type NewestShelf } from "../data/serverHome.ts";
import type { ListProblem as Problem } from "../data/serverLists.ts";
import { words } from "../words.ts";

interface Row {
  kind: BrowseKind;
  shelf: NewestShelf;
}

function isProblem(shelf: NewestShelf): shelf is Problem {
  return shelf.status === "refused" || shelf.status === "failed";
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

interface RowsProps {
  rows: readonly Row[];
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

function Rows({ rows, onRetryAll }: RowsProps) {
  const shelves = rows.map((row) => row.shelf);
  const problems = shelves.filter(isProblem);
  // Every list failing gives the reason's words as the screen, with Try again, which takes focus.
  if (problems.length === shelves.length) return <HomeProblem problems={problems} onRetry={onRetryAll} />;
  // The loading words stay first in every form, so React keeps the one element and a screen reader says them once.
  const loadingWords = <p className="visually-hidden" role="status">{words["state.loading"]()}</p>;
  if (shelves.some((shelf) => shelf.status === "loading")) {
    // The lead's place is held while the lists answer, so the page never moves when the lead lands.
    return (
      <>
        {loadingWords}
        <LeadPlaceholder />
      </>
    );
  }
  // Home is the lead, then Recently added: the newest titles across films and shows, with the lead taken out. A list
  // that fails leaves the other's titles standing, with its own words and Try again under them.
  const merged = interleave(titlesOf(rows, "films"), titlesOf(rows, "shows"));
  const [lead, ...rest] = merged;
  const failed = rows.find((row): row is Row & { shelf: Problem } => isProblem(row.shelf));
  return (
    <>
      {lead && <Lead title={lead} />}
      {rest.length > 0 && (
        <div className="home__rows">
          <TitleRow row={{ id: "recently-added", heading: "heading.recentlyAdded", layout: "poster", titles: rest }} />
        </div>
      )}
      {merged.length === 0 && <EmptyLibrary />}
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

// Home for a signed-in server: only what the server can answer, never a sample. The first release shows no Continue
// watching and reads no history, so the lead and the rows are the library's own newest titles.
export function ServerHome() {
  const heading = useFocusOnNavigate();
  const [filmAttempt, setFilmAttempt] = useState(0);
  const [showAttempt, setShowAttempt] = useState(0);
  const retryAll = () => {
    setFilmAttempt((count) => count + 1);
    setShowAttempt((count) => count + 1);
  };
  const rows: Row[] = [
    { kind: "films", shelf: useNewest("films", filmAttempt) },
    { kind: "shows", shelf: useNewest("shows", showAttempt) },
  ];

  return (
    <div className="home">
      <h1 className="visually-hidden" tabIndex={-1} ref={heading}>{words["heading.home"]()}</h1>
      <StraightLine onClose={() => heading.current?.focus({ preventScroll: true })} />
      <Rows rows={rows} onRetryAll={retryAll} />
    </div>
  );
}
