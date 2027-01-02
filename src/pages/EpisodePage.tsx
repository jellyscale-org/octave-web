import { useRef } from "react";
import { Link } from "react-router";
import type { EpisodeDetails } from "../contract/answers.ts";
import { Stage } from "../components/Stage.tsx";
import { PictureMark } from "../components/PictureMark.tsx";
import { useTabBar } from "../components/TabBar.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { useNameFit } from "../components/useNameFit.ts";
import { useSideways } from "../components/useSideways.ts";
import { TitleColor } from "../components/useTitleColor.ts";
import { dotted, durationWord, type DisplayTitle, type EpisodeAt, type TitleArt } from "../data/display.ts";
import { episodeTitle } from "../data/episodeWords.ts";
import { usePictureMarks } from "../data/pictureMarks.ts";
import { posterArt, wideArt } from "../data/posters.ts";
import { lengthMinutes, seasonAndEpisode, seasonSlug } from "../data/titleDetails.ts";
import { showsFacts, titleFacts, type TitleFacts } from "../data/titleFacts.ts";
import { useTitle } from "../data/titles.ts";
import { isolate, untrusted } from "../data/untrusted.ts";
import { useViewer } from "../data/viewer.tsx";
import { posterAddress } from "../signIn/client.ts";
import { words } from "../words.ts";
import { useOnePlay } from "./useOnePlay.tsx";
import "./episodePage.css";

interface EpisodePageProps {
  details: EpisodeDetails;
  // A sample build's own episode and its show, with their pictures.
  sample?: EpisodeAt & { title: DisplayTitle };
  // Its entry in Continue watching, with the profile's place in it.
  entry?: DisplayTitle;
  // Drawn after the page waited for its details: the viewer's focus stays where it is.
  waited?: boolean;
  // Opened by Choose another version: the versions this play has tried, which go on with its next Play.
  tried?: readonly string[];
}

// Its show's pictures, which color the page and stand in for a still; undefined until the show has answered.
function useShowPictures(showId: string, sample: EpisodePageProps["sample"]): TitleArt | undefined {
  const show = useTitle(showId, useViewer().historyOf, 0);
  if (sample) return { poster: sample.title.art?.poster, wide: sample.title.art?.wide };
  if (show.status === "loading") return undefined;
  if (show.status !== "ok" || show.details.kind !== "show") return {};
  return { poster: posterArt(show.details.poster)?.poster, wide: wideArt(show.details.widePicture) };
}

// The whole description, then who directed it and who is in it, by name alone. What isn't known is left out, label and all.
function About({ facts: { description, director, cast } }: { facts: TitleFacts }) {
  return (
    <>
      {description && <p className="episode-page__description">{isolate(description)}</p>}
      {(director || cast.length > 0) && (
        <dl className="episode-page__people">
          {director && <><dt>{words["details.directedBy"]()}</dt><dd>{isolate(director)}</dd></>}
          {cast.length > 0 && <><dt>{words["heading.cast"]()}</dt><dd>{cast.map(isolate).join(", ")}</dd></>}
        </dl>
      )}
    </>
  );
}

// One episode: its still, or its show's picture, behind its show's name, its own, and what is known of it, with Play and
// More. On a phone Play comes before the description, and held sideways straight after the name, so it stays on the first
// screen.
export function EpisodePage({ details, sample, entry, waited = false, tried }: EpisodePageProps) {
  const name = episodeTitle(details);
  const narrow = useTabBar();
  const sideways = useSideways();
  const intro = useRef<HTMLDivElement>(null);
  const { actions, minutes = lengthMinutes(details), opensVersions } = useOnePlay({
    kind: "episode", id: details.id, name, keptId: details.showId, versions: details.versions,
    watched: details.watched === true, sample: sample !== undefined, entry, tried, saysLength: true,
  });
  const heading = useFocusOnNavigate(waited, opensVersions);
  useNameFit(intro, narrow, name);
  const showPictures = useShowPictures(details.showId, sample);
  const markOf = usePictureMarks(details.ready ? [{ playId: details.id, picksId: details.showId }] : []);

  const showName = untrusted(details.showName);
  const season = seasonSlug({ number: details.seasonNumber, specials: details.seasonSpecials });
  const still = sample?.episode.still ?? (details.still ? posterAddress(details.still) : undefined);
  // Under its show's id, so a still that is gone gives way to the show's own picture.
  const pictured: DisplayTitle = {
    id: details.showId, name: details.showName, kind: "show", year: 0, minutes: 0, seed: sample?.title.seed ?? 0, listOnly: true,
    art: { poster: showPictures?.poster, wide: still ?? showPictures?.wide },
  };
  const line = dotted([seasonAndEpisode(details), minutes === undefined ? undefined : durationWord(minutes)]);
  const mark = markOf(details.id);
  const factsLine = (line || mark) && <p className="title-card__facts">{line}<PictureMark mark={mark} dot={Boolean(line)} /></p>;
  const facts = titleFacts(details);
  const aboutLast = narrow || sideways;
  const sourced = still !== undefined || showsFacts({ ...facts, genres: [], studio: undefined });

  return (
    <>
      {showPictures && <TitleColor key={showPictures.poster ?? showPictures.wide ?? details.showName} title={{ name: details.showName, art: showPictures }} loadPicture />}
      <article className="title-page title-page--card episode-page">
        <Stage title={pictured}>
          <div className="title-card__intro" ref={intro}>
            {showName && <Link className="episode-page__show" to={`/title/${details.showId}/season/${season}`}>{showName}</Link>}
            <h1 className="title-card__name" tabIndex={-1} ref={heading}>{name}</h1>
            {!sideways && factsLine}
            {!aboutLast && <About facts={facts} />}
          </div>
          <div className="title-card__actions">{actions}</div>
          {aboutLast && <div className="title-card__details">{sideways && factsLine}<About facts={facts} /></div>}
        </Stage>
        {sourced && (
          <div className="title-facts">
            <p className="title-facts__source">{words["details.sourcesNote"]({ address: window.location.host })}</p>
          </div>
        )}
      </article>
    </>
  );
}
