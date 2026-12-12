import { useEffect, useRef, useState, type ReactNode } from "react";
import { LeadPlaceholder, RowPlaceholder } from "../components/HomePlaceholders.tsx";
import { Lead } from "../components/Lead.tsx";
import { canRetry, ListProblem, refusalWords } from "../components/ListStates.tsx";
import { StraightLine } from "../components/StraightLine.tsx";
import { TitleRow } from "../components/TitleRow.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { stateSearch, type BrowseKind } from "../data/browse.ts";
import { useContinueWatching, type ContinueShelf } from "../data/continueWatching.ts";
import type { PlainWordKey } from "../data/display.ts";
import { useNewest, type NewestShelf } from "../data/serverHome.ts";
import type { ListProblem as Problem } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";

const newestFirst = stateSearch({ sort: "newest", filters: [] });

interface Row {
  kind: BrowseKind;
  shelf: NewestShelf;
  heading: PlainWordKey;
  onRetry: () => void;
}

function isProblem(shelf: NewestShelf | ContinueShelf): shelf is Problem {
  return shelf.status === "refused" || shelf.status === "failed";
}

// A row that isn't showing its cards yet: its heading, with what stands in their place.
function RowWithHeading({ id, heading, children }: { id: string; heading: PlainWordKey; children: ReactNode }) {
  return (
    <section className="shelf" aria-labelledby={`row-${id}`}>
      <div className="shelf__head">
        <h2 className="shelf__heading" id={`row-${id}`} tabIndex={-1}>{words[heading]()}</h2>
      </div>
      {children}
    </section>
  );
}

// A row that fails keeps its heading and holds its error and Try again; the other rows work.
function NewestRow({ kind, shelf, heading, onRetry }: Row) {
  const id = `${kind}-newest`;
  const [retried, setRetried] = useState(false);

  // Try again goes as the row asks again, so focus waits on the row's heading, and moves to the new one when the
  // answer comes. A row that comes back empty hides, and focus goes to Home's heading.
  useEffect(() => {
    if (!retried) return;
    const rowHeading = document.getElementById(`row-${id}`) ?? document.querySelector<HTMLElement>(".home h1");
    rowHeading?.focus();
  }, [retried, id, shelf.status]);

  function retry() {
    setRetried(true);
    onRetry();
  }

  const note = words["home.newestFirst"]();
  if (shelf.status === "loading" && !retried) return <RowPlaceholder head={{ heading: words[heading](), note, seeAll: true }} />;
  if (shelf.status === "loading") return <RowWithHeading id={id} heading={heading}><RowPlaceholder /></RowWithHeading>;
  if (isProblem(shelf)) {
    return (
      <RowWithHeading id={id} heading={heading}>
        <div className="home__problem">
          <ListProblem problem={shelf} failed={words[kind === "films" ? "error.loadFilms" : "error.loadShows"]()} onRetry={retry} placement="end" onHome />
        </div>
      </RowWithHeading>
    );
  }
  if (shelf.titles.length === 0) return null;
  return (
    <TitleRow
      row={{ id, heading, layout: "poster", titles: shelf.titles }}
      note={note}
      seeAll={{ pathname: `/${kind}`, search: newestFirst }}
      countKnown={!shelf.more}
    />
  );
}

interface ContinueProps {
  shelf: ContinueShelf;
  // Try again was pressed, so focus follows the answer.
  retried: boolean;
  onRetry: () => void;
}

// Continue watching's first title as the lead, or the line saying there is nothing to continue.
function ContinueLead({ shelf, retried }: Omit<ContinueProps, "onRetry">) {
  const lead = shelf.status === "ready" ? shelf.titles[0] : undefined;

  // After Try again, focus goes to the lead's Resume, or to Home's heading when there is nothing to continue.
  useEffect(() => {
    if (!retried || shelf.status !== "ready") return;
    const resume = document.querySelector<HTMLElement>("[data-focus-key='lead/resume']");
    (resume ?? document.querySelector<HTMLElement>(".home h1"))?.focus();
  }, [retried, shelf.status]);

  if (shelf.status !== "ready") return null;
  if (lead) return <Lead title={lead} />;
  return (
    <div className="home__empty">
      <h2 className="home__empty-title">{words["empty.continueTitle"]()}</h2>
      <p className="home__empty-body">{words["empty.continueBody"]()}</p>
    </div>
  );
}

// The titles after the lead's, as the first row; or the row's error and Try again in its place.
function ContinueRow({ shelf, retried, onRetry }: ContinueProps) {
  const id = "continue-watching";
  const heading = "heading.continueWatching";

  // Try again goes as the row asks again, so focus waits on the row's heading.
  useEffect(() => {
    if (retried && shelf.status === "loading") document.getElementById(`row-${id}`)?.focus();
  }, [retried, shelf.status]);

  if (shelf.status === "loading" && !retried) return null;
  if (shelf.status === "loading") return <RowWithHeading id={id} heading={heading}><RowPlaceholder /></RowWithHeading>;
  if (isProblem(shelf)) {
    return (
      <RowWithHeading id={id} heading={heading}>
        <div className="home__problem">
          <ListProblem problem={shelf} failed={words["error.loadContinue"]()} onRetry={onRetry} placement="end" onHome />
        </div>
      </RowWithHeading>
    );
  }
  const titles = shelf.titles.slice(1);
  if (titles.length === 0) return null;
  return <TitleRow row={{ id, heading, layout: "wide", titles }} note={words["home.moreCount"]({ count: titles.length })} />;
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
  continueRow: ContinueProps;
  // Every list was asked at once (Home opening, or Home's own Try again), and no single row has been asked again since.
  askedTogether: boolean;
  onRetryAll: () => void;
}

function Rows({ rows, continueRow, askedTogether, onRetryAll }: RowsProps) {
  const shelves = rows.map((row) => row.shelf);
  const problems = shelves.filter(isProblem);
  if (problems.length === rows.length && isProblem(continueRow.shelf)) {
    return <HomeProblem problems={[continueRow.shelf, ...problems]} onRetry={onRetryAll} />;
  }
  // Until Continue watching first answers, only the lead's place shows: the lead, or the words saying there is
  // nothing to continue, would otherwise land above rows already drawn and push them down.
  // The loading words stay first in both forms, so React keeps the one element and a screen reader says them once.
  const loadingWords = <p className="visually-hidden" role="status">{words["state.loading"]()}</p>;
  if (continueRow.shelf.status === "loading" && !continueRow.retried) {
    return (
      <>
        {loadingWords}
        <LeadPlaceholder />
      </>
    );
  }
  // While lists asked together are still answering, a row's problem waits: if every list fails, Home gives one
  // message instead. A list that never answers fails when the client stops waiting, which ends the wait.
  const holding = askedTogether && [continueRow.shelf, ...shelves].some((shelf) => shelf.status === "loading");
  function holdProblem<Shelf extends NewestShelf | ContinueShelf>(shelf: Shelf): Shelf | { status: "loading" } {
    if (holding && isProblem(shelf)) return { status: "loading" };
    return shelf;
  }
  const empty = shelves.every((shelf) => shelf.status === "ready" && shelf.titles.length === 0);
  const loading = shelves.every((shelf) => shelf.status === "loading");
  const shown = rows.map((row) => ({ ...row, shelf: holdProblem(row.shelf) }));
  return (
    <>
      {loading && loadingWords}
      <ContinueLead shelf={continueRow.shelf} retried={continueRow.retried} />
      {empty && <EmptyLibrary />}
      {!empty && (
        <div className="home__rows">
          <ContinueRow {...continueRow} shelf={holdProblem(continueRow.shelf)} />
          {shown.map((row) => <NewestRow key={row.kind} {...row} />)}
        </div>
      )}
    </>
  );
}

// Home for a signed-in server: only what the server can answer, never a sample. Continue watching shows only
// while this person's history may.
export function ServerHome() {
  const heading = useFocusOnNavigate();
  const viewer = useViewer();
  const [continueAttempt, setContinueAttempt] = useState(0);
  const [filmAttempt, setFilmAttempt] = useState(0);
  const [showAttempt, setShowAttempt] = useState(0);
  const [askedTogether, setAskedTogether] = useState(true);
  const askAgain = (setAttempt: typeof setFilmAttempt) => () => {
    setAskedTogether(false);
    setAttempt((count) => count + 1);
  };
  const retryAll = () => {
    for (const setAttempt of [setContinueAttempt, setFilmAttempt, setShowAttempt]) setAttempt((count) => count + 1);
    setAskedTogether(true);
  };
  const continueRow: ContinueProps = {
    shelf: useContinueWatching(viewer.historyOf, continueAttempt),
    retried: continueAttempt > 0,
    onRetry: askAgain(setContinueAttempt),
  };
  const rows: Row[] = [
    { kind: "films", shelf: useNewest("films", filmAttempt), heading: "heading.films", onRetry: askAgain(setFilmAttempt) },
    { kind: "shows", shelf: useNewest("shows", showAttempt), heading: "heading.shows", onRetry: askAgain(setShowAttempt) },
  ];

  return (
    <div className="home">
      <h1 className="visually-hidden" tabIndex={-1} ref={heading}>{words["heading.home"]()}</h1>
      <StraightLine onClose={() => heading.current?.focus({ preventScroll: true })} />
      <Rows rows={rows} continueRow={continueRow} askedTogether={askedTogether} onRetryAll={retryAll} />
    </div>
  );
}
