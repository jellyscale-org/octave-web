import { useMemo, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router";
import { episodeKey, episodeName, placeEpisode, type DisplayTitle, type Episode, type Season } from "../data/display.ts";
import { sampleSource } from "../data/films.ts";
import { findTitle } from "../data/home.ts";
import { listsFromServer } from "../data/serverLists.ts";
import { sampleDetails, sampleEpisodeIn } from "../data/sampleDetails.ts";
import { TitleColor } from "../components/useTitleColor.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { CantPlay } from "./CantPlay.tsx";
import { nextAfter } from "./nextEpisode.ts";
import { takePlayerStart } from "./playerStart.ts";
import { picksOf } from "./picks.ts";
import { Player } from "./Player.tsx";
import { ServerPlayer } from "./ServerPlayer.tsx";
import "./player.css";
import "./loader.css";
import "./timeline.css";
import "./panels.css";
import "./notice.css";
import "./tracks.css";
import "./howItPlays.css";
import "./short.css";
import "./phoneOffer.css";

type ChosenEpisode = { season: Season; episode: Episode };

// The episode the address names, or else the one the viewer's place is in.
function chosenEpisode(title: DisplayTitle, search: URLSearchParams): ChosenEpisode | undefined {
  const seasonId = search.get("season");
  const number = search.get("episode");
  if (!seasonId || !number) return placeEpisode(title);
  const season = title.seasons?.find((item) => String(item.number ?? "specials") === seasonId);
  const episode = season?.episodes.find((item) => String(item.number) === number);
  if (!season || !episode) return undefined;
  return { season, episode };
}

// "Season 2, episode 4: Night Shift" on the band, under the show's name.
function episodeLine(title: DisplayTitle, chosen: ChosenEpisode | undefined): string | undefined {
  if (title.kind !== "show" || !chosen) return undefined;
  const { season, episode } = chosen;
  if (season.number === undefined) return episodeName(episode);
  if (!episode.name) return words["format.seasonEpisode"]({ season: season.number, episode: episode.number });
  return words["format.episodeLong"]({ season: season.number, episode: episode.number, title: episode.name });
}

// What a failure names: an episode by its own name, under its show and its place there; a film by its name.
function failureNames(title: DisplayTitle, chosen: ChosenEpisode | undefined): { title: string; context?: string } {
  if (title.kind !== "show" || !chosen) return { title: title.name };
  const { season, episode } = chosen;
  if (season.number === undefined) return { title: episodeName(episode), context: title.name };
  const place = words["format.seasonEpisode"]({ season: season.number, episode: episode.number });
  return { title: episodeName(episode), context: words["format.factPair"]({ first: title.name, rest: place }) };
}

// The address holds only the title and the version chosen: never the media link.
export default function PlayerPage() {
  const { titleId = "" } = useParams();
  const [search] = useSearchParams();
  const { pathname, search: query, state } = useLocation();
  const [startAt] = useState(() => takePlayerStart(`${pathname}${query}`));
  // Read on every /watch navigation, never kept from the first: Next replaces this entry with no picks, and the same
  // page draws the episode that follows.
  const picks = picksOf(state);
  const fromStart = search.get("start") === "beginning";
  if (listsFromServer) return <ServerPlayer titleId={titleId} versionId={search.get("version") ?? undefined} resumeAt={startAt} fromStart={fromStart} picks={picks} />;
  return <SamplePlayer titleId={titleId} search={search} startAt={startAt} />;
}

function SamplePlayer({ titleId, search, startAt }: { titleId: string; search: URLSearchParams; startAt: number | undefined }) {
  const { historyOf } = useViewer();
  const named = findTitle(titleId, historyOf);
  // The address may name one episode by itself, as it does after the next one starts.
  const fromAddress = named ? undefined : sampleEpisodeIn(titleId, historyOf);
  const title = named ?? fromAddress?.title;
  const chosen = fromAddress ?? (title ? chosenEpisode(title, search) : undefined);
  const kind = title?.kind ?? "other";
  // By kind alone, so the film playing never changes with the title's facts.
  // Where the film paused as this page was left, waiting there; otherwise from the beginning.
  const source = useMemo(() => {
    const sample = kind === "other" ? undefined : sampleSource(kind);
    if (!sample || startAt === undefined) return sample;
    return { ...sample, start: { at: startAt, paused: true } };
  }, [kind, startAt]);
  const back = title
    ? { to: `/title/${title.id}`, word: words["action.backToTitle"]({ title: title.name }) }
    : { to: "/", word: words["action.backToDetails"]() };

  if (!title || !source) {
    return (
      <div className="player">
        {title && <TitleColor title={title} loadPicture />}
        <CantPlay kind={kind} back={back} />
      </div>
    );
  }
  const playing = chosen ? episodeKey(title, chosen.season, chosen.episode) : title.id;
  const details = sampleDetails(title.id, historyOf);
  const next = details?.kind === "show" ? nextAfter(details.seasons, playing) : undefined;
  // A new title gets a new <video>: an element that held one engine is not reused by the next.
  return (
    <>
      <TitleColor title={title} loadPicture />
      <Player
        key={playing}
        id={playing}
        title={title.name}
        episode={episodeLine(title, chosen)}
        artwork={title.art?.poster ?? title.art?.wide}
        kind={kind}
        back={back}
        source={source}
        next={next && { ...next, to: `/watch/${next.id}` }}
        failureNames={failureNames(title, chosen)}
      />
    </>
  );
}
