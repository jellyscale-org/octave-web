import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { askAhead, askAheadPause, stopAskingAhead } from "../data/askAhead.ts";
import type { DisplayTitle, Place } from "../data/display.ts";
import { dotted, factLine, nextEpisode, placeKey, placeWatched, watchPath } from "../data/display.ts";
import { durationWord } from "../data/display.ts";
import { onContinue } from "../data/home.ts";
import { noteCard } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { spoken } from "../player/time.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { PlayButton, resumeDetail, type PlayDetail } from "./PlayButton.tsx";
import { StackedStage, Stage } from "./Stage.tsx";
import { TitleMenu } from "./TitleMenu.tsx";
import { endsAt, useMinuteClock } from "./useClock.ts";
import { TitleColor } from "./useTitleColor.ts";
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

// The lead's play button from the start: the running time and when it would end.
function leadDetail(now: number, minutes: number | undefined): PlayDetail | undefined {
  if (!minutes) return undefined;
  const time = endsAt(now, minutes);
  const shown = words["format.endsAt"]({ length: durationWord(minutes), time });
  const inWords = spoken(minutes * 60);
  if (!inWords) return { shown, heard: shown };
  return { shown, heard: words["format.endsAt"]({ length: inWords, time }) };
}

// A Continue watching entry's button: Resume with its place, or Play for a show's next episode not yet started, with
// where the episode sits and its running time.
function entryButton(now: number, title: DisplayTitle, place: Place | undefined): { action: string; detail?: PlayDetail } {
  const resume = title.resume;
  const episode = resume?.episode;
  const action = episode?.action ?? words[resume?.started ? "action.resume" : "action.play"]();
  if (resume?.started) return { action, detail: resumeDetail(now, episode?.where, place) };
  if (!episode) return { action, detail: leadDetail(now, resume?.minutes) };
  const line = dotted([episode.where, resume?.minutes === undefined ? undefined : durationWord(resume.minutes)]);
  return { action, detail: line ? { shown: line, heard: line } : undefined };
}

// The first title in Continue watching, or with nothing to continue the newest, large. It never follows focus or the
// pointer.
export function Lead({ title }: { title: DisplayTitle }) {
  const navigate = useNavigate();
  const viewer = useViewer();
  const now = useMinuteClock();
  const hasPlace = viewer.hasPlace(placeKey(title), Boolean(title.place));
  // The place names the length of what plays; the lead's button never shows the place line itself.
  const place = hasPlace ? title.place : undefined;
  const { wide, compact, probe, compactProbe } = useWideTitle();
  // The lead is the title most likely opened next; Home's own lists are asked for first.
  useEffect(() => {
    const timer = window.setTimeout(() => askAhead(title.id), askAheadPause);
    return () => {
      window.clearTimeout(timer);
      stopAskingAhead(title.id);
    };
  }, [title.id]);
  // Removing the lead makes the next title the lead, under the same Resume; with none left, the next row's first card.
  const afterRemove = () => {
    const resume = document.querySelector<HTMLElement>("[data-focus-key='lead/resume']");
    const nextRow = document.querySelector<HTMLElement>("[data-title-row] [data-title-focus][tabindex='0']");
    (resume ?? nextRow)?.focus();
  };

  const button = title.resume
    ? entryButton(now, title, place)
    : { action: words["action.play"](), detail: leadDetail(now, leadMinutes(title, place)) };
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
      <Link
        className="icon-button lead__details"
        to={`/title/${title.id}`}
        onClick={() => noteCard(title)}
        data-focus-key="lead/details"
        aria-label={words["action.details"]()}
      >
        <Icon name="article" />
        <span className="lead__details-tip" aria-hidden="true">{words["action.details"]()}</span>
      </Link>
    </>
  );

  // The lead is always on the stage a title's page has: wide or compact in a window at least as wide as tall, the
  // stacked form otherwise. Its words are the title, its kind and year, then the button and Details, at every width; a
  // title to continue has no kind and year, as its button already says where it is.
  const stacked = !wide && !compact;
  const body = (
    <>
      <div className="title-card__intro">
        <h2 className="title-card__name" id="lead-title">{title.name}</h2>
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
        : <Stage title={title} compact={compact}>{body}</Stage>}
    </section>
  );

  // shortcut: a server's title has no title menu, since the server keeps no marks or removals yet;
  // give it the menu once it does.
  if (title.listOnly) return lead;
  return (
    <TitleMenu
      target={{
        title,
        key: placeKey(title),
        watched: placeWatched(title),
        standsForEpisode: true,
        onContinue: onContinue(title.id, viewer.historyOf),
        hasPlace: Boolean(title.place),
        showDetails: true,
        afterRemove,
      }}
    >
      {lead}
    </TitleMenu>
  );
}
