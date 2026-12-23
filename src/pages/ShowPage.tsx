import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import type { Episode, Season, ShowDetails } from "../contract/models.ts";
import type { DisplayTitle, EpisodeAt } from "../data/display.ts";
import { dotted, durationWord, factLine, phoneFactLine } from "../data/display.ts";
import { displayed } from "../data/serverLists.ts";
import { sampleEpisodes, sampleFacts } from "../data/sampleDetails.ts";
import { cleanedFact, showsFacts, titleFacts } from "../data/titleFacts.ts";
import {
  episodeAction,
  episodeNotReady,
  episodeNumbers,
  lengthMinutes,
  namedTracks,
  orderedEpisodes,
  orderedSeasons,
  readyVersions,
  resumeAction,
  seasonAt,
  seasonLabel,
  seasonSlug,
  versionNames,
} from "../data/titleDetails.ts";
import { useEpisodeDetails } from "../data/titles.ts";
import { isolate } from "../data/untrusted.ts";
import { posterAddress } from "../signIn/client.ts";
import { useViewer } from "../data/viewer.tsx";
import { useKeptTitle } from "../components/useKeptTitle.ts";
import { words } from "../words.ts";
import { EpisodeCard, EpisodeRow } from "../components/EpisodeCard.tsx";
import { PlayButton } from "../components/PlayButton.tsx";
import { resumeDetail } from "../components/playDetail.ts";
import { useMinuteClock } from "../components/useClock.ts";
import { ListProblem } from "../components/ListStates.tsx";
import { chosenSubtitle, subtitlesOff } from "../components/subtitleChoices.ts";
import { chosenTrack, TrackChoicesWaiting, TrackRows, useDisplayShowsHdr } from "../components/TrackChoices.tsx";
import { TitleMore } from "../components/TitleMore.tsx";
import { Seasons, seasonsAsTabs, seasonTabId } from "../components/Seasons.tsx";
import { CardChoice, TitleCard } from "../components/TitleCard.tsx";
import { TitleCredits } from "../components/TitleFacts.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import type { Picks } from "../player/picks.ts";

interface ShowPageProps {
  details: ShowDetails;
  // A sample build's own extras: its pictures, description, cast and stills. A server gives a show no facts of its own.
  sample?: DisplayTitle;
  // The show's entry in Continue watching: the episode it carries on with, and the profile's place in it.
  entry?: DisplayTitle;
  seasonId?: string;
  // Drawn after the page waited for its details: its words stay where they were, and so does the viewer's focus.
  waited?: boolean;
}

interface Located {
  season: Season;
  episode: Episode;
}

const panelId = "season-episodes";
const noSampleEpisodes: ReadonlyMap<string, EpisodeAt> = new Map();

// What Play plays: the episode Continue watching carries on with, where the show lists it; otherwise the first listed.
function episodeToPlay(seasons: readonly Season[], entry: DisplayTitle | undefined): Located | undefined {
  const playId = entry?.resume?.playId;
  for (const listed of seasons) {
    const episode = listed.episodes.find((item) => item.id === playId);
    if (episode) return { season: listed, episode };
  }
  const season = seasons.find((item) => item.episodes.length > 0);
  const [episode] = orderedEpisodes(season?.episodes ?? []);
  return season && episode ? { season, episode } : undefined;
}

// Where the episode Play plays sits, "Season 1, episode 1", for Play's second line; none for a special or an
// episode with no number.
function seasonAndEpisode({ season, episode }: Located): string | undefined {
  const numbers = episodeNumbers(episode);
  if (season.specials || numbers === undefined) return undefined;
  return words["format.seasonEpisode"]({ season: season.number, episode: numbers });
}

// A server's still, on its own address only; none for none.
function serverStill(still: string | null | undefined): string | undefined {
  if (!still) return undefined;
  return posterAddress(still);
}

const gridKeys = new Set(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"]);

// The card a key moves to: the next or previous, the one a row below or above as the grid is drawn, or either end,
// passing over cards that don't play. None where the key leads past the grid's edge.
function cardAfter(key: string, index: number, reachable: readonly number[], columns: number): number | undefined {
  if (key === "Home") return reachable[0];
  if (key === "End") return reachable.at(-1);
  const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
  const step = steps[key] ?? 0;
  if (step > 0) return reachable.find((at) => at >= index + step);
  return reachable.findLast((at) => at <= index + step);
}

// How many cards the grid draws across, as laid out.
function columnsOf(list: HTMLElement | null): number {
  const template = list ? getComputedStyle(list).gridTemplateColumns : "none";
  // A list of rows is one across.
  if (template === "none") return 1;
  return template.split(" ").filter(Boolean).length;
}

export function ShowPage({ details, sample, entry, seasonId, waited = false }: ShowPageProps) {
  const heading = useFocusOnNavigate(waited);
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const viewer = useViewer();
  const grid = useRef<HTMLOListElement>(null);
  const [activeEpisode, setActiveEpisode] = useState(0);
  const [chosenAudio, setChosenAudio] = useState<string>();
  const [chosenSubtitles, setChosenSubtitles] = useState<string>();
  const [chosenVersion, setChosenVersion] = useState<string>();
  const showsHdr = useDisplayShowsHdr();
  const now = useMinuteClock();

  const seasons = orderedSeasons(details.seasons);
  const facts = factLine({ kind: "show", year: details.year, extent: words["format.seasonCount"]({ count: seasons.length }) });
  const enriched = titleFacts(sample ? sampleFacts(sample) : {});
  const phoneFacts = phoneFactLine({
    genres: enriched.genres,
    year: details.year,
    extent: words["format.seasonCount"]({ count: seasons.length }),
  });
  const own = sample ? sampleEpisodes(sample) : noSampleEpisodes;
  const toPlay = episodeToPlay(seasons, entry);
  // The episode Continue watching names was stopped part-way: Play resumes it.
  const resumed = entry?.resume?.started && entry.resume.playId === toPlay?.episode.id ? entry : undefined;
  const season = seasonAt(seasons, seasonId ?? (toPlay ? seasonSlug(toPlay.season) : undefined));
  const episodes = orderedEpisodes(season?.episodes ?? []);
  // A sample's own episode always plays from its card; a server's only once ready.
  const reachable = episodes.flatMap((episode, index) => (episode.ready || (sample && own.has(episode.id)) ? [index] : []));
  const selected = reachable.includes(activeEpisode) ? activeEpisode : reachable[0];
  const tabs = seasonsAsTabs(seasons);

  const { known, answered, problems, again, askAgain } = useEpisodeDetails([...(toPlay ? [toPlay.episode.id] : []), ...episodes.map((episode) => episode.id)], viewer.historyOf);
  // An episode's still and description: a sample's own, else what the episode's own details say, the still on this
  // server's own address only.
  const stillOf = (id: string) => own.get(id)?.episode.still ?? serverStill(known.get(id)?.still);
  const aboutOf = (id: string) => {
    const synopsis = cleanedFact(known.get(id)?.description);
    return own.get(id)?.episode.note ?? (synopsis && isolate(synopsis));
  };
  // One episode with a still makes the whole season cards, so it keeps one shape; with none it is a list of words.
  const cards = episodes.some((episode) => stillOf(episode.id) !== undefined);
  // Rows turning into cards, once a still arrives, draw every episode anew: the one that had focus takes it back.
  const focusedEpisode = useRef<number>(undefined);
  useLayoutEffect(() => {
    const at = focusedEpisode.current;
    if (at === undefined || document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`${details.id}/episode/${at}`)}"]`)?.focus();
  }, [cards, details.id]);
  const versionsOf = (id: string) => readyVersions(known.get(id)?.versions ?? []);
  const firstMinutesOf = (id: string) => lengthMinutes(versionsOf(id)[0]);
  const playVersions = toPlay ? versionsOf(toPlay.episode.id) : [];
  // The version chosen in More plays, else the one the server chooses for this device.
  const playVersion = playVersions.find((item) => item.id === chosenVersion) ?? playVersions[0];
  const playNames = versionNames(playVersions, showsHdr);
  const minutesOf = (id: string) => (id === toPlay?.episode.id ? lengthMinutes(playVersion) : firstMinutesOf(id));
  // Kept for the whole show, and shown as the episode Play starts has it.
  const picked = { audio: chosenAudio, subtitle: chosenSubtitles };
  const kept = useKeptTitle(sample ? undefined : details.id, playVersions, chosenVersion, picked);
  const audio = kept.rows("audio", namedTracks(playVersion, "audio"));
  const subtitles = kept.rows("subtitle", namedTracks(playVersion, "subtitle"));
  // Audio and subtitles come with the episode's own answer, after the show's; until then their room is kept.
  const tracksPending = Boolean(toPlay?.episode.ready) && !answered.has(toPlay?.episode.id ?? "");
  // An episode's running time, too: until then its card keeps room for it.
  const timePending = (episode: Episode) => episode.ready && !answered.has(episode.id);
  const playAt = toPlay ? own.get(toPlay.episode.id) : undefined;

  // Focus moves to the chosen season once its episodes are drawn, never before: the address changes first, and a
  // key pressed in between would land in the season being replaced. The first change of address mounts the page afresh.
  // Only right after choosing: a reload, Back or Forward to the same entry leaves focus where loading puts it.
  const focusSeason = navigationType === "REPLACE" ? (location.state as { focusSeason?: string } | null)?.focusSeason : undefined;
  useLayoutEffect(() => {
    if (!focusSeason) return;
    document.querySelector<HTMLElement>(`[data-season-key="${CSS.escape(focusSeason)}"]`)?.focus();
  }, [focusSeason, location.key]);

  function chooseSeason(chosen: Season) {
    // A season replaces the page's entry, so one Back leaves the show.
    const slug = seasonSlug(chosen);
    navigate(`/title/${details.id}/season/${slug}`, { replace: true, state: { sameView: true, focusSeason: slug } });
    setActiveEpisode(0);
  }

  // A season's episodes are one Tab stop, moved within by the arrows, Home and End.
  function onEpisodeKeyDown(event: KeyboardEvent<HTMLElement>, index: number) {
    if (!gridKeys.has(event.key)) return;
    event.preventDefault();
    const chosen = cardAfter(event.key, index, reachable, columnsOf(grid.current));
    if (chosen === undefined) return;
    document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`${details.id}/episode/${chosen}`)}"]`)?.focus();
  }

  // The episode focused, however it got there (the arrows, a click, or focus put back after Back), holds the one Tab
  // stop. By keyboard its whole card comes into view, still and ring too, not only its name.
  function onEpisodeFocus(event: FocusEvent<HTMLElement>, index: number) {
    setActiveEpisode(index);
    focusedEpisode.current = index;
    if (event.currentTarget.matches(":focus-visible")) event.currentTarget.closest("li")?.scrollIntoView({ block: "nearest" });
  }

  // Focus the viewer moved out of the episodes, to something else, is theirs to keep.
  function onEpisodesBlur(event: FocusEvent<HTMLElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && !event.currentTarget.contains(next)) focusedEpisode.current = undefined;
  }

  // A pick belongs to the tracks of the version that listed it, so another version starts with none of them.
  function chooseVersion(id: string) {
    setChosenVersion(id);
    setChosenAudio(undefined);
    setChosenSubtitles(undefined);
  }

  // A sample plays its own episode; a server plays the episode itself, by its id, with the version chosen here and the
  // tracks the viewer chose in the pills beside Play.
  function playFirst() {
    if (!toPlay) return;
    if (!sample) {
      const search = chosenVersion ? `?${new URLSearchParams({ version: chosenVersion })}` : "";
      const picks: Picks = {
        ...(chosenAudio === undefined ? {} : { audioTrackId: chosenAudio }),
        ...(chosenSubtitles === undefined || chosenSubtitles === subtitlesOff ? {} : { subtitleTrackId: chosenSubtitles }),
        ...(chosenSubtitles === subtitlesOff ? { subtitlesOff: true } : {}),
      };
      return navigate(`/watch/${toPlay.episode.id}${search}`, { state: picks });
    }
    if (!playAt) return;
    const search = new URLSearchParams({ season: String(playAt.season.number ?? "specials"), episode: String(playAt.episode.number) });
    navigate({ pathname: `/watch/${sample.id}`, search: `?${search}` });
  }

  function action() {
    if (!toPlay) return undefined;
    if (!toPlay.episode.ready) return <p className="title-page__not-ready" role="status">{episodeNotReady(toPlay.episode)}</p>;
    if (sample && !playAt) return undefined;
    const where = seasonAndEpisode(toPlay);
    // With another season open, Play names its season, unless its second line already does.
    const otherSeason = season === toPlay.season || where ? undefined : toPlay.season;
    if (resumed) {
      return (
        <PlayButton
          action={resumeAction(toPlay.episode, true, otherSeason)}
          title={details.name}
          titleFirst
          detail={resumeDetail(now, where, resumed.place)}
          place={resumed.place}
          focusKey="title/primary"
          onClick={playFirst}
        />
      );
    }
    const minutes = minutesOf(toPlay.episode.id);
    const line = dotted([where, minutes === undefined ? undefined : durationWord(minutes)]);
    return (
      <PlayButton
        action={episodeAction(toPlay.episode, false, otherSeason)}
        title={details.name}
        titleFirst
        detail={line ? { shown: line, heard: line } : undefined}
        focusKey="title/primary"
        onClick={playFirst}
      />
    );
  }

  const primary = action();
  // Version is chosen in More, and only where the episode that plays has another to choose.
  const more = playVersions.length > 1 && (
    <TitleMore
      name={details.name}
      versions={playVersions.map((item, index) => ({ id: item.id, label: playNames[index] ?? "", selected: item === playVersion }))}
      onPick={chooseVersion}
    />
  );
  const tracks = primary && audio.length > 0 && toPlay?.episode.ready && (
    <div className="card-choices">
      <TrackRows
        audio={audio}
        subtitles={subtitles}
        chosenAudio={chosenTrack(audio, chosenAudio ?? kept.audio)?.track.id}
        chosenSubtitles={chosenSubtitle(subtitles, chosenSubtitles ?? kept.subtitles)}
        onAudio={(id) => {
          setChosenAudio(id);
          kept.keep("audio", audio, id);
        }}
        onSubtitles={(id) => {
          setChosenSubtitles(id);
          kept.keep("subtitle", subtitles, id);
        }}
        Row={CardChoice}
      />
    </div>
  );
  // Audio and Subtitles that didn't come leave their line and the way forward in their place, unless tracks already
  // shown stay through the problem; a running time that didn't come is only left out.
  const playId = toPlay?.episode.id ?? "";
  const playProblem = primary && toPlay?.episode.ready && audio.length === 0 ? problems.get(playId) : undefined;
  const tracksProblem = playProblem && (
    <ListProblem
      problem={playProblem}
      failed={words["error.loadTracks"]()}
      retrying={again.has(playId)}
      placement="end"
      onRetry={() => {
        tracksAskedAgain.current = true;
        askAgain();
      }}
    />
  );
  // Try again that brings the tracks takes its own button away: the keyboard goes back to Play beside it.
  const tracksAskedAgain = useRef(false);
  const tracksMissing = Boolean(playProblem);
  useLayoutEffect(() => {
    if (tracksMissing || !tracksAskedAgain.current) return;
    tracksAskedAgain.current = false;
    if (document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>('[data-focus-key="title/primary"]')?.focus();
  }, [tracksMissing]);
  const choices = tracksPending || (tracks && kept.pending) ? <TrackChoicesWaiting /> : tracksProblem || tracks || undefined;

  return (
    <article className="title-page title-page--card">
      <TitleCard
        name={details.name}
        headingRef={heading}
        title={sample ?? displayed(details, "show")}
        facts={facts}
        phoneFacts={phoneFacts}
        enriched={enriched}
        actions={<>{primary}{more}</>}
        choices={choices}
        hold={waited ? "keep" : undefined}
      />
      <section className="title-section" aria-labelledby="episodes-heading">
        <h2 className="visually-hidden" id="episodes-heading">
          {season ? `${words["heading.episodes"]()}, ${seasonLabel(season)}` : words["heading.episodes"]()}
        </h2>
        {season && <Seasons seasons={seasons} selected={season} panelId={panelId} onChoose={chooseSeason} />}
        <div id={panelId} role={tabs && season ? "tabpanel" : undefined} aria-labelledby={tabs && season ? seasonTabId(seasons, season) : undefined}>
          {episodes.length === 0 ? (
            <div className="episodes__empty" role="status">
              <p className="episodes__empty-title">{words["empty.seasonTitle"]()}</p>
              <p>{words["empty.seasonBody"]()}</p>
            </div>
          ) : (
            <ol className={cards ? "episode-cards" : "episode-list"} ref={grid} onBlur={onEpisodesBlur}>
              {episodes.map((episode, index) => {
                const at = own.get(episode.id);
                const Episode = cards ? EpisodeCard : EpisodeRow;
                return (
                  <Episode
                    key={episode.id}
                    episode={episode}
                    minutes={minutesOf(episode.id)}
                    timePending={timePending(episode)}
                    sample={sample && at ? { title: sample, at } : undefined}
                    still={stillOf(episode.id)}
                    about={aboutOf(episode.id)}
                    focusKey={`${details.id}/episode/${index}`}
                    active={selected === index}
                    onKeyDown={(event) => onEpisodeKeyDown(event, index)}
                    onFocus={(event) => onEpisodeFocus(event, index)}
                  />
                );
              })}
            </ol>
          )}
        </div>
      </section>
      {/* Stills and episode descriptions show only on cards, so cards mean something came from the enrichment. */}
      <TitleCredits facts={enriched} sourced={showsFacts(enriched) || cards} />
    </article>
  );
}
