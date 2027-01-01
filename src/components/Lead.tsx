import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { askAhead, askAheadPause, stopAskingAhead } from "../data/askAhead.ts";
import type { DisplayTitle, Place } from "../data/display.ts";
import { factLine, nextEpisode, watchPath } from "../data/display.ts";
import { durationWord } from "../data/display.ts";
import { usePictureMarks, type Markable } from "../data/pictureMarks.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { PlayButton } from "./PlayButton.tsx";
import { factDetail, markLast, resumeDetail, startDetail, type PlayDetail } from "./playDetail.ts";
import { StackedStage, Stage } from "./Stage.tsx";
import { TitleMenu } from "./TitleMenu.tsx";
import { useMinuteClock } from "./useClock.ts";
import { TitleColor } from "./useTitleColor.ts";
import { useTitleInPicture } from "./useTitleInPicture.ts";
import { useWideTitle } from "./useWideTitle.ts";

// The lead's line under its title: its kind and its year, as the first release's Home draws it ("Film · 2022").
function leadFacts(title: DisplayTitle): string {
  return factLine({ kind: title.kind, year: title.year || null });
}

// The running time the lead would play: the length the place names, or without one a film's or a show's next episode's.
function leadMinutes(title: DisplayTitle, place: Place | undefined): number | undefined {
  if (place) return place.durationMinutes;
  if (title.listOnly) return undefined;
  if (title.kind === "show") return nextEpisode(title)?.episode.minutes ?? title.minutes;
  return title.minutes;
}

// What the lead would play: a film, or a Continue watching entry's episode. A whole show gets no mark.
function markable(title: DisplayTitle): Markable[] {
  if (title.kind === "show" && !title.resume) return [];
  return [{ playId: title.resume?.playId ?? title.id, picksId: title.id }];
}

// The mark as known when the button was first drawn: one that comes later would move it.
function useDrawnMark(title: DisplayTitle): string | undefined {
  const wanted = markable(title);
  const markOf = usePictureMarks(wanted);
  const playId = wanted[0]?.playId ?? "";
  const [drawn, setDrawn] = useState(() => ({ playId, mark: markOf(playId) }));
  if (drawn.playId !== playId) setDrawn({ playId, mark: markOf(playId) });
  return drawn.mark;
}

// A Continue watching entry's button: Resume with its place, or Play for a show's next episode not yet started, with
// where the episode sits and its running time.
function entryButton(now: number, title: DisplayTitle, place: Place | undefined): { action: string; detail?: PlayDetail } {
  const resume = title.resume;
  const episode = resume?.episode;
  const action = episode?.action ?? words[resume?.started ? "action.resume" : "action.play"]();
  if (resume?.started) return { action, detail: resumeDetail(now, episode?.where, place) };
  if (!episode) return { action, detail: startDetail(now, resume?.minutes) };
  return { action, detail: factDetail([episode.where, resume?.minutes === undefined ? undefined : durationWord(resume.minutes)]) };
}

// The first title in Continue watching, or with nothing to continue the newest, large. It never follows focus or the
// pointer.
export function Lead({ title, onAccepted }: { title: DisplayTitle; onAccepted?: () => void }) {
  const navigate = useNavigate();
  const viewer = useViewer();
  const now = useMinuteClock();
  const hasPlace = viewer.hasPlace(Boolean(title.place));
  // The place names the length of what plays; the lead's button never shows the place line itself.
  const place = hasPlace ? title.place : undefined;
  const { wide, compact, probe, compactProbe } = useWideTitle();
  const { inPicture, art } = useTitleInPicture(title);
  const mark = useDrawnMark(title);
  // The lead is the title most likely opened next; Home's own lists are asked for first.
  useEffect(() => {
    const timer = window.setTimeout(() => askAhead(title.id), askAheadPause);
    return () => {
      window.clearTimeout(timer);
      stopAskingAhead(title.id);
    };
  }, [title.id]);
  const button = title.resume
    ? entryButton(now, title, place)
    : { action: words["action.play"](), detail: startDetail(now, leadMinutes(title, place)) };
  const actions = (
    <>
      <PlayButton
        action={button.action}
        title={title.name}
        titleFirst={false}
        detail={markLast(button.detail, mark)}
        place={title.resume?.started ? place : undefined}
        focusKey="lead/resume"
        onClick={() => navigate(watchPath(title))}
      />
      <button className="icon-button lead__more" type="button" data-menu-open="" data-focus-key="lead/more" aria-label={words["action.moreFor"]({ title: title.name })}>
        <Icon name="more" />
        <span className="lead__tip" aria-hidden="true">{words["action.more"]()}</span>
      </button>
    </>
  );

  // The lead is always on the stage a title's page has: wide or compact in a window at least as wide as tall, the
  // stacked form otherwise. Its words are the title, its kind and year, then the button and the dots, at every width; a
  // title to continue has no kind and year, as its button already says where it is.
  const stacked = !wide && !compact;
  const body = (
    <>
      <div className="title-card__intro">
        <h2 className={inPicture ? "visually-hidden" : "title-card__name"} id="lead-title">{title.name}</h2>
        {!title.resume && <p className="title-card__facts">{leadFacts(title)}</p>}
      </div>
      <div className="title-card__actions">{actions}</div>
    </>
  );
  const lead = (
    <section className={stacked ? "lead lead--stacked" : "lead"} aria-labelledby="lead-title">
      <TitleColor key={title.id} title={title} />
      <span className="title-layout-probe" ref={probe} aria-hidden="true" />
      <span className="title-layout-probe title-layout-probe--compact" ref={compactProbe} aria-hidden="true" />
      {stacked
        ? <StackedStage title={title}>{body}</StackedStage>
        : <Stage title={title} compact={compact} inPicture={inPicture} art={art}>{body}</Stage>}
    </section>
  );

  return <TitleMenu target={{ title, hasPlace: Boolean(title.place), showDetails: true, onAccepted }}>{lead}</TitleMenu>;
}
