import { useState } from "react";
import { useNavigate } from "react-router";
import type { FilmDetails } from "../contract/answers.ts";
import type { DisplayTitle } from "../data/display.ts";
import { durationWord, factLine, phoneFactLine } from "../data/display.ts";
import { nonePlays, versionAsked, versionShown } from "../data/playability.ts";
import { displayed } from "../data/serverLists.ts";
import { showsFacts, titleFacts } from "../data/titleFacts.ts";
import { lengthMinutes, readyVersions, versionNames } from "../data/titleDetails.ts";
import { untrusted } from "../data/untrusted.ts";
import { filmWatchRow } from "../data/watched.ts";
import { words } from "../words.ts";
import { CantPlayPill } from "../components/CantPlayPill.tsx";
import { leadingName, versionRows } from "../components/cantPlayVersions.ts";
import { PlayButton } from "../components/PlayButton.tsx";
import { playDetail, resumeDetail, startDetail, versionFirst } from "../components/playDetail.ts";
import { useLimitLead } from "../components/usePictureLimit.ts";
import { useTabBar } from "../components/TabBar.tsx";
import { chosenSubtitle, subtitlesOff } from "../components/subtitleChoices.ts";
import { trackLists, versionLists, waitingTrackLists } from "../components/titleLists.ts";
import { chosenTrack, useDisplayShowsHdr } from "../components/trackChoices.ts";
import { TitleMore } from "../components/TitleMore.tsx";
import { TitleCard } from "../components/TitleCard.tsx";
import { TitleCredits } from "../components/TitleFacts.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { useMinuteClock } from "../components/useClock.ts";
import { useKeptTitle } from "../components/useKeptTitle.ts";
import { useDroppedPicks, usePlayability } from "../components/usePlayability.ts";
import type { Picks } from "../player/picks.ts";
import { markPlayPressed } from "../player/playMarks.ts";
import { goSideways } from "../player/sideways.ts";
import { untriedVersion } from "../player/tooSlow.ts";

interface FilmPageProps {
  details: FilmDetails;
  // A sample build's own extras: its pictures and its place. Its facts come in its details, as a server's do.
  sample?: DisplayTitle;
  // The film's entry in Continue watching, with the profile's place in it.
  entry?: DisplayTitle;
  // Drawn after the page waited for its details: its words stay where they were, and so does the viewer's focus.
  waited?: boolean;
  // Opened by Choose another version: the versions this play has tried, which go on with its next Play.
  tried?: readonly string[];
}

export function FilmPage({ details, sample, entry, waited = false, tried }: FilmPageProps) {
  const ready = readyVersions(details.versions);
  // There, Version opens on the first version not tried, and has focus; More shows only with another to choose.
  const openAt = tried && ready.length > 1 ? untriedVersion(ready, tried) : undefined;
  const heading = useFocusOnNavigate(waited, openAt !== undefined);
  const navigate = useNavigate();
  const now = useMinuteClock();
  const showsHdr = useDisplayShowsHdr();
  const narrow = useTabBar();
  const limitLead = useLimitLead();
  const [chosenVersion, setChosenVersion] = useState<string>();
  const [chosenAudio, setChosenAudio] = useState<string>();
  const [chosenSubtitles, setChosenSubtitles] = useState<string>();

  const names = versionNames(ready, showsHdr);
  const cannot = usePlayability(!sample && ready.length > 0 ? details.id : undefined);
  // The page shows this version, else the first listed.
  const named = versionShown(ready, chosenVersion, cannot);
  const version = ready.find((item) => item.id === named) ?? ready[0];
  useDroppedPicks(version?.id, setChosenAudio, setChosenSubtitles);
  const unplayable = nonePlays(ready, cannot);
  const minutes = lengthMinutes(version);
  const picked = { audio: chosenAudio, subtitle: chosenSubtitles };
  const kept = useKeptTitle(sample ? undefined : details.id, ready, named, picked);
  const audio = kept.rows("audio", version);
  const subtitles = kept.rows("subtitle", version);
  const facts = factLine({ kind: "film", year: details.year, extent: minutes === undefined ? undefined : durationWord(minutes) });
  const enriched = titleFacts(details);
  const phoneFacts = phoneFactLine({ genres: enriched.genres, year: details.year });

  // A pick belongs to the tracks of the version that listed it, so another version starts with none of them.
  function chooseVersion(id: string) {
    setChosenVersion(id);
    setChosenAudio(undefined);
    setChosenSubtitles(undefined);
  }

  // A sample plays its own film. A server's plays the version the viewer asked for, or the one the server chooses.
  const asked = versionAsked(named, chosenVersion, chosenAudio ?? (chosenSubtitles === subtitlesOff ? undefined : chosenSubtitles));
  const watch = sample ? `/watch/${sample.id}` : `/watch/${details.id}${asked ? `?${new URLSearchParams({ version: asked })}` : ""}`;
  // Only what the viewer chose here is a pick, for this Play alone: the default More shows is no choice of theirs.
  const picks: Picks = {
    ...(chosenAudio === undefined ? {} : { audioTrackId: chosenAudio }),
    ...(chosenSubtitles === undefined || chosenSubtitles === subtitlesOff ? {} : { subtitleTrackId: chosenSubtitles }),
    ...(chosenSubtitles === subtitlesOff ? { subtitlesOff: true } : {}),
    ...(chosenVersion !== undefined && named === chosenVersion ? { versionPicked: true } : {}),
    ...(asked === undefined && named !== undefined ? { shownVersionId: named } : {}),
    ...(tried === undefined ? {} : { tried }),
  };
  // A film stopped part-way resumes there, with the time left where its length is known; Play with no start carries on
  // from the server's place.
  const resumed = entry?.resume?.started ? entry : undefined;
  // Under 600 px the meta line leaves the running time out, so Play carries it.
  const fresh = narrow ? startDetail(now, minutes) : playDetail(now, undefined, minutes);
  const play = (
    <PlayButton
      action={words[resumed ? "action.resume" : "action.play"]()}
      title={details.name}
      titleFirst
      detail={versionFirst(limitLead ?? leadingName(ready, names, version, cannot), resumed ? resumeDetail(now, undefined, resumed.place) : fresh)}
      place={resumed?.place}
      focusKey="title/primary"
      onClick={() => navigate(watch, { state: sample ? null : picks })}
    />
  );
  const cantPlay = <CantPlayPill title={details.name} reason={cannot.get(version?.id ?? "")} />;
  const notReady = <p className="title-page__not-ready" role="status">{words["title.notReady"]()}</p>;
  const readyAction = unplayable ? cantPlay : play;

  function tracks() {
    if (ready.length === 0 || unplayable) return [];
    if (kept.pending) return waitingTrackLists();
    return trackLists({
      audio,
      subtitles,
      chosenAudio: chosenTrack(audio, chosenAudio ?? kept.plays(version))?.track.id,
      chosenSubtitles: chosenSubtitle(subtitles, chosenSubtitles ?? kept.subtitles),
      onAudio: (id) => {
        setChosenAudio(id);
        kept.keep("audio", audio, id);
      },
      onSubtitles: (id) => {
        setChosenSubtitles(id);
        kept.keep("subtitle", subtitles, id);
      },
    });
  }

  // The same Play, with the same picks, from the film's start.
  function startOver() {
    markPlayPressed();
    goSideways();
    const fromStart = `${watch}${watch.includes("?") ? "&" : "?"}start=beginning`;
    navigate(fromStart, { state: sample ? null : picks });
  }

  const more = (
    <TitleMore
      title={{ id: details.id, kind: "film", name: details.name }}
      startOver={resumed && !unplayable && ready.length > 0 ? { label: words["action.startOver"](), onPress: startOver } : undefined}
      // A sample build has no server to tell.
      marks={sample ? [] : [filmWatchRow(details.id, details.watched === true)]}
      lists={[...tracks(), ...versionLists(versionRows(ready, names, version, cannot), chooseVersion)]}
      openAt={openAt}
    />
  );

  return (
    <article className="title-page title-page--card">
      <TitleCard
        name={details.name}
        headingRef={heading}
        title={sample ?? displayed(details, "film")}
        label={untrusted(details.label)}
        facts={facts}
        phoneFacts={phoneFacts}
        enriched={enriched}
        actions={<>{ready.length === 0 ? notReady : readyAction}{more}</>}
        hold={waited ? "keep" : undefined}
      />
      <TitleCredits facts={enriched} sourced={showsFacts(enriched)} />
    </article>
  );
}
