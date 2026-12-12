import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { useFocusOnNavigate } from "../components/focus.ts";
import { refusalWords } from "../components/ListStates.tsx";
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
function showAddress(details: TitleDetails): string | undefined {
  if (details.kind === "season") return `/title/${details.showId}/season/${seasonSlug(details)}`;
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
      {details.kind === "film"
        ? <FilmPage key={details.id} details={details} sample={sample} waited={waited} />
        : <ShowPage key={details.id} details={details} sample={sample} waited={waited} seasonId={seasonId ?? search.get("season") ?? undefined} />}
    </>
  );
}

interface TitleProblemProps {
  state: Exclude<TitleState, { status: "loading" | "ok" }>;
  onRetry: () => void;
}

// A title that is gone says so with Back; any other problem says why, with Try again where trying again can help.
function TitleProblem({ state, onRetry }: TitleProblemProps) {
  const heading = useFocusOnNavigate();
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
        <Link className="button button--quiet" to="/">{words["action.back"]()}</Link>
      </>
    );
  }
  const { title, body } = refusalWords(reason, action);
  return (
    <div role="alert">
      <h1 className="page-title" tabIndex={-1} ref={heading}>{title}</h1>
      <p className="title-page__note title-page__message">{body}</p>
      {canRetry && (
        <button className="button button--secondary" type="button" ref={retryButton} onClick={onRetry}>
          {words["action.tryAgain"]()}
        </button>
      )}
    </div>
  );
}
