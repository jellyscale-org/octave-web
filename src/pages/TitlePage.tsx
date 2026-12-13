import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { useFocusOnNavigate } from "../components/focus.ts";
import { backWord, rememberTitle, useGoBack } from "../components/goBack.ts";
import { Icon } from "../components/Icons.tsx";
import { useTabBar } from "../components/TabBar.tsx";
import { refusalWords } from "../components/ListStates.tsx";
import { FaintWordmark, WholeScreenError } from "../components/States.tsx";
import { TitleColor } from "../components/useTitleColor.ts";
import type { TitleDetails } from "../data/catalog.ts";
import { findTitle } from "../data/home.ts";
import { displayed, knownCard } from "../data/serverLists.ts";
import { seasonSlug } from "../data/titleDetails.ts";
import { useTitle, type TitleState } from "../data/titles.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { FilmPage } from "./FilmPage.tsx";
import { ShowPage } from "./ShowPage.tsx";
import { TitleWaiting, type TitleProblemState } from "./TitleWaiting.tsx";

// Where a season's or an episode's id leads: its show's page, at its season.
function showAddress(details: TitleDetails): string | undefined {  if (details.kind === "season") return `/title/${details.showId}/season/${seasonSlug(details)}`;
  if (details.kind === "episode") {
    return `/title/${details.showId}/season/${seasonSlug({ number: details.seasonNumber, specials: details.seasonSpecials })}`;
  }
  return undefined;
}

export function TitlePage() {
  const { titleId = "", seasonId } = useParams();
  const [search] = useSearchParams();
  const viewer = useViewer();
  const [attempt, setAttempt] = useState(0);
  const state = useTitle(titleId, viewer.historyOf, attempt);
  // A Back that leads back to this title's page is named for the title, so the page says the name it shows.
  const shownName = state.status === "ok" ? state.details.name : null;
  useEffect(() => {
    if (shownName !== null && shownName !== "") rememberTitle(shownName);
  }, [shownName]);
  // The last problem this title's details had, which stays shown while Try again asks.
  const [failed, setFailed] = useState<{ id: string; problem: TitleProblemState; retried: boolean }>();
  const card = knownCard(titleId);
  // This title's page waited for its details before drawing them.
  const [waitedFor, setWaitedFor] = useState<string>();
  if (state.status === "loading" && waitedFor !== titleId) setWaitedFor(titleId);
  const waited = waitedFor === titleId;
  const retry = () => {
    if (failed) setFailed({ ...failed, retried: true });
    setAttempt((count) => count + 1);
  };

  if (state.status === "refused" || state.status === "failed") {
    if (failed?.problem !== state) setFailed({ id: titleId, problem: state, retried: false });
  }
  if (state.status === "ok" && failed) setFailed(undefined);
  // Try again pressed here: its line and button wait for the answer.
  const retrying = failed?.id === titleId && failed.retried ? failed.problem : undefined;
  if (state.status === "loading" && retrying && card) return <TitleWaiting card={card} failure={{ problem: retrying, retrying: true, onRetry: retry }} />;
  if (state.status === "loading" && retrying) return <TitleProblem state={retrying} retrying onRetry={retry} />;
  if (state.status === "loading") return <TitleWaiting card={card} />;
  if (state.status !== "ok") {
    const gone = state.status === "refused" && state.reason === "title-not-found";
    // What the card told stays, with the way forward where Play would be.
    if (card && !gone) return <TitleWaiting card={card} failure={{ problem: state, retrying: false, onRetry: retry }} />;
    return <TitleProblem state={state} onRetry={retry} />;
  }

  const { details } = state;
  const elsewhere = showAddress(details);
  if (elsewhere) return <Navigate to={elsewhere} replace />;
  // A title joined into another answers under that one's id.
  if (details.id !== titleId) return <Navigate to={seasonId ? `/title/${details.id}/season/${seasonId}` : `/title/${details.id}`} replace />;

  const sample = findTitle(details.id, viewer.historyOf);
  if (details.kind !== "film" && details.kind !== "show") return null;
  return (
    <>
      <TitleColor key={details.id} title={sample ?? displayed(details, details.kind)} />
      <TitleBack parent={details.kind === "film" ? "films" : "shows"} />
      {details.kind === "film"
        ? <FilmPage key={details.id} details={details} sample={sample} waited={waited} />
        : <ShowPage key={details.id} details={details} sample={sample} waited={waited} seasonId={seasonId ?? search.get("season") ?? undefined} />}
    </>
  );
}

// A window under 600 px wide has no top bar to leave by, so the title's page keeps Back at its top left. It goes where
// any Back goes, and is named for it.
function TitleBack({ parent }: { parent: "films" | "shows" }) {
  const narrow = useTabBar();
  const goBack = useGoBack(`/${parent}`);
  if (!narrow) return null;
  const name = backWord(parent);
  return (
    <Link className="icon-button title-page__back" to={`/${parent}`} aria-label={name} title={name} onClick={goBack}>
      <Icon name="back" />
    </Link>
  );
}

interface TitleProblemProps {
  state: Exclude<TitleState, { status: "loading" | "ok" }>;
  onRetry: () => void;
  // Try again was pressed and its answer hasn't come: the button waits, and the wait is heard.
  retrying?: boolean;
}

// A title that is gone says so with Back. Any other problem, with nothing of the title known, takes the whole screen:
// what failed and why, then Try again where trying again can help, and Back.
function TitleProblem({ state, onRetry, retrying = false }: TitleProblemProps) {
  const heading = useFocusOnNavigate();
  const goBack = useGoBack("/");
  const retryButton = useRef<HTMLButtonElement>(null);
  const reason = state.status === "refused" ? state.reason : "failed";
  const action = state.status === "refused" ? state.action : "retry";
  const gone = reason === "title-not-found";
  const canRetry = !gone && (action === "retry" || action === "reload");

  useEffect(() => {
    if (canRetry) retryButton.current?.focus();
  }, [canRetry]);

  if (gone) {
    return (
      <>
        <h1 className="page-title" tabIndex={-1} ref={heading}>
          {words["reason.server.title-not-found.title"]({ kind: "other" })}
        </h1>
        <p className="title-page__note title-page__message">{words["reason.server.title-not-found.body"]()}</p>
        <Link className="button button--quiet" to="/" onClick={goBack}>{words["action.back"]()}</Link>
      </>
    );
  }
  return (
    <div className="sign-in__main sign-in__main--error">
      <FaintWordmark />
      <WholeScreenError title={words["error.loadTitle"]()} body={refusalWords(reason, action).body} headingRef={heading}>
        {canRetry && (
          <button
            className="button button--primary"
            type="button"
            ref={retryButton}
            aria-disabled={retrying || undefined}
            onClick={retrying ? undefined : onRetry}
          >
            {words["action.tryAgain"]()}
          </button>
        )}
        <button className="button button--secondary" type="button" onClick={() => goBack()}>{words["action.back"]()}</button>
      </WholeScreenError>
      <span className="visually-hidden" role="status">{retrying ? words["state.loading"]() : ""}</span>
    </div>
  );
}
