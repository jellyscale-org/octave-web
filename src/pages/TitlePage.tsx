import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { useFocusOnNavigate } from "../components/focus.ts";
import { backWord, rememberTitle, tabAddress, useGoBack } from "../components/goBack.ts";
import { TitleBack } from "../components/TitleBack.tsx";
import { parentOf, type Tab } from "../components/openedFrom.ts";
import { refusalWords } from "../components/ListStates.tsx";
import { FaintWordmark, WholeScreenError } from "../components/States.tsx";
import { TitleColor } from "../components/useTitleColor.ts";
import type { TitleDetails } from "../data/catalog.ts";
import { entryFor, entryPlaying, useContinueWatching } from "../data/continueWatching.ts";
import { episodeTitle } from "../data/episodeWords.ts";
import { findTitle } from "../data/home.ts";
import { sampleEpisodeIn } from "../data/sampleDetails.ts";
import { displayed, knownCard, listsFromServer } from "../data/serverLists.ts";
import { seasonSlug } from "../data/titleDetails.ts";
import { useTitle, type TitleState } from "../data/titles.ts";
import { takeVersionChoice } from "../player/tooSlow.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { EpisodePage } from "./EpisodePage.tsx";
import { FilmPage } from "./FilmPage.tsx";
import { ShowPage } from "./ShowPage.tsx";
import { TitleWaiting, type TitleProblemState } from "./TitleWaiting.tsx";

// Where a season's id leads: its show's page, at that season.
function showAddress(details: TitleDetails): string | undefined {
  return details.kind === "season" ? `/title/${details.showId}/season/${seasonSlug(details)}` : undefined;
}

// An episode without a name of its own goes by its number.
function pageName(details: TitleDetails): string | null {
  return details.kind === "episode" ? episodeTitle(details) : details.name;
}

export function TitlePage() {
  const { titleId = "", seasonId } = useParams();
  const [search] = useSearchParams();
  const viewer = useViewer();
  const [attempt, setAttempt] = useState(0);
  const state = useTitle(titleId, viewer.historyOf, attempt);
  // Where the profile is in this title comes only with Continue watching, so the page waits for both, and Play never
  // turns into Resume under the viewer. A Continue watching that fails leaves Play, which still carries on from the
  // server's place.
  const continued = useContinueWatching(listsFromServer ? viewer.historyOf : null, 0);
  // Arrived at by Choose another version: the versions this play has tried. Taken as the page arrives, so a page that
  // never draws the film drops them.
  const [choice] = useState(() => ({ titleId, tried: takeVersionChoice(titleId) }));
  // A Back that leads back to this title's page is named for the title, so the page says the name it shows.
  const shownName = state.status === "ok" ? pageName(state.details) : null;
  useEffect(() => {
    if (shownName !== null && shownName !== "") rememberTitle(shownName);
  }, [shownName]);
  // The last problem this title's details had, which stays shown while Try again asks.
  const [failed, setFailed] = useState<{ id: string; problem: TitleProblemState; retried: boolean }>();
  const card = knownCard(titleId);
  const parent = parentOf(state.status === "ok" ? state.details.kind : card?.kind);
  // This title's page waited for its details before drawing them.
  const [waitedFor, setWaitedFor] = useState<string>();
  const loading = state.status === "loading" || (state.status === "ok" && continued.status === "loading");
  if (loading && waitedFor !== titleId) setWaitedFor(titleId);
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
  if (state.status === "loading" && retrying && card) {
    return <TitleWaiting card={card} parent={parent} failure={{ problem: retrying, retrying: true, onRetry: retry }} />;
  }
  if (state.status === "loading" && retrying) return <TitleProblem state={retrying} parent={parent} retrying onRetry={retry} />;
  if (state.status === "loading") return <TitleWaiting card={card} parent={parent} />;
  if (state.status !== "ok") {
    const gone = state.status === "refused" && state.reason === "title-not-found";
    // What the card told stays, with the way forward where Play would be.
    if (card && !gone) return <TitleWaiting card={card} parent={parent} failure={{ problem: state, retrying: false, onRetry: retry }} />;
    return <TitleProblem state={state} parent={parent} onRetry={retry} />;
  }
  if (continued.status === "loading") return <TitleWaiting card={card} parent={parent} />;

  const { details } = state;
  const elsewhere = showAddress(details);
  if (elsewhere) return <Navigate to={elsewhere} replace />;
  // A title joined into another answers under that one's id.
  if (details.id !== titleId) return <Navigate to={seasonId ? `/title/${details.id}/season/${seasonId}` : `/title/${details.id}`} replace />;

  const tried = choice.titleId === details.id ? choice.tried : undefined;
  if (details.kind === "episode") {
    return (
      <>
        <TitleBack parent={parent} name={episodeTitle(details)} />
        <EpisodePage key={details.id} details={details} sample={sampleEpisodeIn(details.id, viewer.historyOf)} entry={entryPlaying(continued, details.id)} waited={waited} tried={tried} />
      </>
    );
  }

  const sample = findTitle(details.id, viewer.historyOf);
  const entry = entryFor(continued, details.id);
  if (details.kind !== "film" && details.kind !== "show") return null;
  const shown = sample ?? displayed(details, details.kind);
  // The page's color is its poster's, which the page doesn't draw while a wide picture stands in its place.
  const posterUnseen = Boolean(shown.art?.poster && (shown.art.wide ?? shown.art.lettered));
  return (
    <>
      {/* Another picture or name, once its match is corrected, gives the page another color. */}
      <TitleColor key={`${details.id} ${details.poster ?? details.name}`} title={shown} loadPicture={posterUnseen} />
      <TitleBack parent={parent} name={details.name} />
      {details.kind === "film"
        ? <FilmPage key={details.id} details={details} sample={sample} entry={entry} waited={waited} tried={tried} />
        : <ShowPage key={details.id} details={details} sample={sample} entry={entry} waited={waited} seasonId={seasonId ?? search.get("season") ?? undefined} />}
    </>
  );
}

interface TitleProblemProps {
  state: Exclude<TitleState, { status: "loading" | "ok" }>;
  // The screen this title's Back opens when nothing of Octave lies behind.
  parent: Tab;
  onRetry: () => void;
  // Try again was pressed and its answer hasn't come: the button waits, and the wait is heard.
  retrying?: boolean;
}

// A title that is gone says so with Back. Any other problem, with nothing of the title known, takes the whole screen:
// what failed and why, then Try again where trying again can help, and Back.
function TitleProblem({ state, parent, onRetry, retrying = false }: TitleProblemProps) {
  const heading = useFocusOnNavigate();
  const goBack = useGoBack(tabAddress(parent));
  const back = backWord(parent);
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
        <TitleBack parent={parent} />
        <h1 className="page-title" tabIndex={-1} ref={heading}>
          {words["reason.server.title-not-found.title"]({ kind: "other" })}
        </h1>
        <p className="title-page__note title-page__message">{words["reason.server.title-not-found.body"]()}</p>
        <Link className="button button--quiet" to={tabAddress(parent)} onClick={goBack}>{back}</Link>
      </>
    );
  }
  return (
    <div className="sign-in__main sign-in__main--error">
      <TitleBack parent={parent} />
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
        <button className="button button--secondary" type="button" onClick={() => goBack()}>{back}</button>
      </WholeScreenError>
      <span className="visually-hidden" role="status">{retrying ? words["state.loading"]() : ""}</span>
    </div>
  );
}
