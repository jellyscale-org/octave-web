import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { Version } from "../contract/models.ts";
import type { DisplayTitle } from "../data/display.ts";
import { nonePlays } from "../data/playability.ts";
import { lengthMinutes, readyVersions, versionNames } from "../data/titleDetails.ts";
import { filmWatchRow } from "../data/watched.ts";
import { words } from "../words.ts";
import { CantPlayPill } from "../components/CantPlayPill.tsx";
import { leadingName, versionRows } from "../components/cantPlayVersions.ts";
import { PlayButton } from "../components/PlayButton.tsx";
import { playDetail, resumeDetail, startDetail, versionFirst } from "../components/playDetail.ts";
import { useLimitLead } from "../components/usePictureLimit.ts";
import { subtitlesOff } from "../components/subtitleChoices.ts";
import { trackLists, versionLists } from "../components/titleLists.ts";
import { useDisplayShowsHdr } from "../components/trackChoices.ts";
import { TitleMore } from "../components/TitleMore.tsx";
import { useMinuteClock } from "../components/useClock.ts";
import { useDroppedPicks, usePlayability } from "../components/usePlayability.ts";
import type { Picks } from "../player/picks.ts";
import { markPlayPressed } from "../player/playMarks.ts";
import { goSideways } from "../player/sideways.ts";
import { untriedVersion } from "../player/tooSlow.ts";

interface OnePlay {
  kind: "film" | "episode";
  id: string;
  name: string;
  // What its kept sound and subtitles belong to: the film itself, or the episode's show.
  keptId: string;
  versions: readonly Version[];
  watched: boolean;
  // A sample build plays its own, and has no server to ask or tell.
  sample: boolean;
  // Its entry in Continue watching, with the profile's place in it.
  entry?: DisplayTitle;
  // Opened by Choose another version: the versions this play has tried, which go on with its next Play.
  tried?: readonly string[];
  // The page doesn't show the running time where Play stands, so Play carries it.
  saysLength: boolean;
}

interface OnePlayShown {
  // Play or Resume, or the words that take its place, and More.
  actions: ReactNode;
  // The running time of the version Play takes, once known.
  minutes: number | undefined;
  // The page opens with More at its versions, which has focus.
  opensVersions: boolean;
}

// What the page of a single thing to play, a film or an episode, plays and offers.
export function useOnePlay({ kind, id, name, keptId, versions, watched, sample, entry, tried, saysLength }: OnePlay): OnePlayShown {
  const ready = readyVersions(versions);
  // There, Version opens on the first version not tried, and has focus; More shows only with another to choose.
  const openAt = tried && ready.length > 1 ? untriedVersion(ready, tried) : undefined;
  const navigate = useNavigate();
  const now = useMinuteClock();
  const showsHdr = useDisplayShowsHdr();
  const limitLead = useLimitLead();
  const [chosenVersion, setChosenVersion] = useState<string>();
  const [chosenAudio, setChosenAudio] = useState<string>();
  const [chosenSubtitles, setChosenSubtitles] = useState<string>();

  const names = versionNames(ready, showsHdr);
  // A server plays the version the viewer asked for, or the one it chooses.
  const { cannot, named, version, asked, inUse } = usePlayability({
    titleId: !sample && ready.length > 0 ? id : undefined,
    keptId,
    versions: ready,
    chosenVersion,
    audio: chosenAudio,
    subtitles: chosenSubtitles,
  });
  useDroppedPicks(version?.id, setChosenAudio, setChosenSubtitles);
  const unplayable = nonePlays(ready, cannot);
  const minutes = lengthMinutes(version);

  // A pick belongs to the tracks of the version that listed it, so another version starts with none of them.
  function chooseVersion(chosen: string) {
    setChosenVersion(chosen);
    setChosenAudio(undefined);
    setChosenSubtitles(undefined);
  }

  const watch = `/watch/${id}${asked && !sample ? `?${new URLSearchParams({ version: asked })}` : ""}`;
  // Only what the viewer chose here is a pick, for this Play alone: the default More shows is no choice of theirs.
  const picks: Picks = {
    ...(chosenAudio === undefined ? {} : { audioTrackId: chosenAudio }),
    ...(chosenSubtitles === undefined || chosenSubtitles === subtitlesOff ? {} : { subtitleTrackId: chosenSubtitles }),
    ...(chosenSubtitles === subtitlesOff ? { subtitlesOff: true } : {}),
    ...(chosenVersion !== undefined && named === chosenVersion ? { versionPicked: true } : {}),
    ...(tried === undefined ? {} : { tried }),
  };
  // One stopped part-way resumes there, with the time left where its length is known; Play with no start carries on
  // from the server's place.
  const resumed = entry?.resume?.started ? entry : undefined;
  const fresh = saysLength ? startDetail(now, minutes) : playDetail(now, undefined, minutes);
  const play = (
    <PlayButton
      action={words[resumed ? "action.resume" : "action.play"]()}
      title={name}
      titleFirst
      detail={versionFirst(limitLead ?? leadingName(ready, names, version, cannot), resumed ? resumeDetail(now, undefined, resumed.place) : fresh)}
      place={resumed?.place}
      focusKey="title/primary"
      onClick={() => navigate(watch, { state: sample ? null : picks })}
    />
  );
  const cantPlay = <CantPlayPill title={name} reason={cannot.get(version?.id ?? "")} />;
  const notReady = <p className="title-page__not-ready" role="status">{words["title.notReady"]()}</p>;
  const readyAction = unplayable ? cantPlay : play;

  function tracks() {
    if (ready.length === 0 || unplayable) return [];
    return trackLists({ version, inUse, keptId: sample ? undefined : keptId, onAudio: setChosenAudio, onSubtitles: setChosenSubtitles });
  }

  // The same Play, with the same picks, from the start.
  function startOver() {
    markPlayPressed();
    goSideways();
    const fromStart = `${watch}${watch.includes("?") ? "&" : "?"}start=beginning`;
    navigate(fromStart, { state: sample ? null : picks });
  }

  const more = (
    <TitleMore
      title={{ id, kind: kind === "film" ? "film" : "show", name }}
      // An episode is matched with its show, on the show's page.
      correctable={kind === "film"}
      startOver={resumed && !unplayable && ready.length > 0 ? { label: words["action.startOver"](), onPress: startOver } : undefined}
      marks={sample ? [] : [filmWatchRow(id, watched)]}
      lists={[...tracks(), ...versionLists(versionRows(ready, names, version, cannot), chooseVersion)]}
      openAt={openAt}
    />
  );

  return { actions: <>{ready.length === 0 ? notReady : readyAction}{more}</>, minutes, opensVersions: openAt !== undefined };
}
