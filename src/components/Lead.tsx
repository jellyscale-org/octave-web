import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { askAhead, askAheadPause, stopAskingAhead } from "../data/askAhead.ts";
import type { DisplayTitle, Place } from "../data/display.ts";
import { factLine, nextEpisode, watchPath } from "../data/display.ts";
import { durationWord } from "../data/display.ts";
import { noteCard } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { PlayButton } from "./PlayButton.tsx";
import { factDetail, resumeDetail, startDetail, type PlayDetail } from "./playDetail.ts";
import { StackedStage, Stage } from "./Stage.tsx";
import { TitleMenu } from "./TitleMenu.tsx";
import { useMinuteClock } from "./useClock.ts";
import { useMenuSheet } from "./useMedia.ts";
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
  // Only a title to continue has a dots button. On a phone it takes the place of Details, the first row of its sheet.
  const asSheet = useMenuSheet();
  const hasMore = title.resume !== undefined;
  const hasDetails = !hasMore || !asSheet;
  const actions = (
    <>
      <PlayButton
        action={button.action}
        title={title.name}
        titleFirst={false}
        detail={button.detail}
        place={title.resume?.started ? place : undefined}
        focusKey="lead/resume"
        onClick={() => navigate(watchPath(title))}
      />
      {hasDetails && (
        <Link
          className="icon-button lead__details"
          to={`/title/${title.id}`}
          onClick={() => noteCard(title)}
          data-focus-key="lead/details"
          aria-label={words["action.details"]()}
        >
          <Icon name="article" />
          <span className="lead__tip" aria-hidden="true">{words["action.details"]()}</span>
        </Link>
      )}
      {hasMore && (
        <button className="icon-button lead__more" type="button" data-menu-open="" data-focus-key="lead/more" aria-label={words["action.moreFor"]({ title: title.name })}>
          <Icon name="more" />
          <span className="lead__tip" aria-hidden="true">{words["action.more"]()}</span>
        </button>
      )}
    </>
  );

  // The lead is always on the stage a title's page has: wide or compact in a window at least as wide as tall, the
  // stacked form otherwise. Its words are the title, its kind and year, then the button and Details, at every width; a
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

  // shortcut: a server's title has its menu in Continue watching alone; give a recently added lead one once it can be
  // marked.
  if (title.listOnly && !title.resume) return lead;
  return <TitleMenu target={{ title, hasPlace: Boolean(title.place), showDetails: true, onAccepted }}>{lead}</TitleMenu>;
}
