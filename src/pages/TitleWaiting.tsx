import { useLayoutEffect } from "react";
import { useNavigationType } from "react-router";
import { ListProblem } from "../components/ListStates.tsx";
import { TitleBack } from "../components/TitleBack.tsx";
import type { Tab } from "../components/openedFrom.ts";
import { useStagePresent } from "../components/Stage.tsx";
import { Placeholder } from "../components/States.tsx";
import { TitleCard } from "../components/TitleCard.tsx";
import { TitleColor } from "../components/useTitleColor.ts";
import { usePatience } from "../components/usePatience.ts";
import { dotted, durationWord, factLine, phoneFactLine, type DisplayTitle } from "../data/display.ts";
import type { TitleState } from "../data/titles.ts";
import { words } from "../words.ts";

const seasonPlaceholders = 3;
const episodePlaceholders = 5;

// A show's seasons and episodes while they are on their way: tabs, then rows, in their own places.
function EpisodesWaiting() {
  return (
    <section className="title-section" aria-hidden="true">
      <div className="seasons">
        {Array.from({ length: seasonPlaceholders }, (_, index) => (
          <span className="seasons__tab seasons__tab--waiting" key={index}><Placeholder className="placeholder--tab" /></span>
        ))}
      </div>
      <ol className="episode-list">
        {Array.from({ length: episodePlaceholders }, (_, index) => (
          <li className="episode-row" key={index}><Placeholder className="placeholder--episode" /></li>
        ))}
      </ol>
    </section>
  );
}

// Play's placeholder: the shape of a "Play episode 1" button, its words drawn unseen so it takes that button's size.
function PlayWaiting() {
  return (
    <span className="play-button placeholder placeholder--play" aria-hidden="true">
      <span className="play-button__ring" />
      <span className="play-button__words">
        <span className="play-button__action">{words["action.playEpisodeNumber"]({ episode: 1 })}</span>
        <span className="play-button__detail">{dotted([words["format.seasonEpisode"]({ season: 1, episode: 1 }), durationWord(41)])}</span>
      </span>
    </span>
  );
}

// Audio and Subtitles, as pills of the placeholder tone where the choices will be.
function ChoicesWaiting() {
  return (
    <div className="card-choices" aria-hidden="true">
      <Placeholder className="placeholder--choice" />
      <Placeholder className="placeholder--choice" />
    </div>
  );
}

export type TitleProblemState = Extract<TitleState, { status: "refused" | "failed" }>;

interface TitleWaitingProps {
  card: DisplayTitle | undefined;
  // The screen this title's Back opens when nothing of Octave lies behind.
  parent: Tab;
  // The details didn't come: the way forward stands where Play would be, and stays, waiting, while Try again asks.
  failure?: { problem: TitleProblemState; retrying: boolean; onRetry: () => void };
}

// A title's page while its details are on their way, on the neutral ground until its color is known. What its card
// already told (its name, kind, year and pictures) shows at once, on the stage the page will have; after a moment,
// still placeholders stand for the rest in their own places. The page takes focus once it is drawn, never here.
export function TitleWaiting({ card, failure, parent }: TitleWaitingProps) {
  const shown = usePatience() && !failure;
  const navigationType = useNavigationType();
  // A page opened anew starts at its top, as the page itself will.
  useLayoutEffect(() => {
    if (navigationType === "PUSH") window.scrollTo({ top: 0, behavior: "instant" });
  }, [navigationType]);
  const actions = failure
    ? <ListProblem problem={failure.problem} failed={words["error.loadTitle"]()} retrying={failure.retrying} onRetry={failure.onRetry} placement="part" backParent={parent} />
    : <PlayWaiting />;
  const status = !failure && <p className="visually-hidden" role="status">{words["state.loading"]()}</p>;
  // The placeholders hold their room from the start, so the words stay put, and are seen once the wait has passed.
  const waited = shown ? "" : undefined;
  if (!card) {
    return (
      <>
        <TitleBack parent={parent} />
        <article className="title-page title-page--card title-page--waiting" data-waited={waited}>{status}<NothingKnown /></article>
      </>
    );
  }
  return (
    <>
      <TitleBack parent={parent} />
      <article className="title-page title-page--card title-page--waiting" data-waited={waited}>
        {status}
        <TitleColor key={card.id} title={card} />
        <TitleCard
          name={card.name}
          headingRef={null}
          title={card}
          label={card.label}
          facts={factLine({ kind: card.kind, year: card.year || null })}
          phoneFacts={phoneFactLine({ genres: [], year: card.year || null })}
          actions={actions}
          choices={failure ? undefined : <ChoicesWaiting />}
          hold="note"
        />
        {card.kind === "show" && !failure && <EpisodesWaiting />}
      </article>
    </>
  );
}

// Opened by its address, nothing of the title is known: after a moment, its name's line and Play, on the neutral stage.
function NothingKnown() {
  useStagePresent();
  return (
    <div className="title-card title-card--plain" aria-hidden="true">
      <div className="title-card__body">
        <div className="title-card__intro"><Placeholder className="placeholder--name" /></div>
        <div className="title-card__actions"><PlayWaiting /></div>
      </div>
    </div>
  );
}
