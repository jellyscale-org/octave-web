import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Version } from "../contract/models.ts";
import { savedPicks } from "../data/keptPicks.ts";
import { maxPictureOf, type PictureLimit } from "../data/pictureLimit.ts";
import { askPlayability, noneRuledOut, versionAsked, versionShown, type CannotPlayHere, type Playability } from "../data/playability.ts";
import { playLanguages } from "../data/playbacks.ts";
import { namedTracks } from "../data/titleDetails.ts";
import { useViewer } from "../data/viewer.tsx";
import { deviceStatement } from "../player/deviceStatement.ts";
import { failedHere } from "../player/failedHere.ts";
import { hintsFor } from "../player/languageHints.ts";
import { playWish, type Picked } from "../player/playWish.ts";
import { followPrimaryPress, primaryButton } from "./playPress.ts";
import { chosenSubtitle, subtitlesOff } from "./subtitleChoices.ts";
import { chosenTrack } from "./trackChoices.ts";

type SetPick = Dispatch<SetStateAction<string | undefined>>;

// A track pick belongs to the version that listed it: where Play moves to another, as a late answer makes it, the picks
// go. Off is no track of a version, so it stays.
export function useDroppedPicks(versionId: string | undefined, setAudio: SetPick, setSubtitles: SetPick) {
  const [shown, setShown] = useState(versionId);
  if (shown === versionId) return;
  setShown(versionId);
  setAudio(undefined);
  setSubtitles((now) => (now === subtitlesOff ? now : undefined));
}

// The sound and the subtitle in use, or Off; a page says neither where the server didn't.
interface InUse {
  audio?: string;
  subtitles?: string;
}

interface PageTitle {
  // The film, or the episode Play names, once it has a version to play; none for a sample, which has no server to ask.
  titleId: string | undefined;
  // What the profile's choice is kept for: the film, or the whole show.
  keptId: string;
  versions: readonly Version[];
  // What the viewer picked on this page.
  chosenVersion: string | undefined;
  audio: string | undefined;
  subtitles: string | undefined;
}

interface Answered {
  titleId: string;
  cannot: CannotPlayHere;
  // The version Play was last said to choose: it stays shown, with what was picked in it, when a later ask fails.
  versionId?: string;
  wouldPlay?: Playability["wouldPlay"];
}

// Asked as Play asks, so the page never promises what Play would refuse or choose otherwise.
async function ask(titleId: string, keptId: string, picked: Picked, limit: PictureLimit | undefined, signal: AbortSignal): Promise<Playability | undefined> {
  // A choice still being saved is waited for, as the server allows for what it keeps.
  const [device, languages] = await Promise.all([deviceStatement(failedHere), playLanguages(signal).catch(() => undefined), savedPicks(keptId, signal)]);
  const { audioTrackId, subtitleTrackId, off } = picked;
  const hints = hintsFor({ languages, audioPick: audioTrackId, subtitlePick: subtitleTrackId, subtitlesChosen: off });
  const wish = playWish(picked, { ...hints, signs: subtitleTrackId === undefined });
  return askPlayability(titleId, device, { ...wish, ...(limit === undefined ? {} : { maxPicture: maxPictureOf(limit) }) }, signal);
}

// A sample's Play starts on what its file starts on.
function fileDefaults(version: Version | undefined): InUse {
  return {
    audio: chosenTrack(namedTracks(version, "audio"), undefined)?.track.id,
    subtitles: chosenSubtitle(namedTracks(version, "subtitle"), undefined),
  };
}

// Which of the title's versions can't play here, and what Play would play now: asked on each visit, and again when a pick
// changes it. Neither the page nor Play waits for it.
export function usePlayability({ titleId, keptId, versions, chosenVersion, audio, subtitles }: PageTitle) {
  const limit = useViewer().preferences.pictureLimit;
  const [answer, setAnswer] = useState<Answered>();
  // What had focus as the answer was drawn, to see whether the answer took it away.
  const focused = useRef<Element | null>(null);
  const press = useRef<ReturnType<typeof followPrimaryPress>>(undefined);

  const known = answer?.titleId === titleId ? answer : undefined;
  const cannot = known?.cannot ?? noneRuledOut;
  // The page shows this version, else the first listed.
  const named = versionShown(versions, chosenVersion, cannot, known?.versionId);
  const version = versions.find((item) => item.id === named) ?? versions[0];
  const asked = versionAsked(named, chosenVersion, audio ?? (subtitles === subtitlesOff ? undefined : subtitles));

  // From the page's first draw: a show's Play is there before its episode's versions are known, and can be pressed.
  useLayoutEffect(() => {
    const following = followPrimaryPress();
    press.current = following;
    return () => following.stop();
  }, []);

  useEffect(() => {
    if (titleId === undefined) return;
    const leaving = new AbortController();
    const off = subtitles === subtitlesOff;
    const picked = { versionId: asked, audioTrackId: audio, subtitleTrackId: off ? undefined : subtitles, off };
    void ask(titleId, keptId, picked, limit, leaving.signal)
      .catch(() => undefined)
      .then((next) => {
        if (leaving.signal.aborted) return;
        press.current?.afterPress(() => {
          if (leaving.signal.aborted) return;
          focused.current = document.activeElement;
          setAnswer((last) => {
            const before = last?.titleId === titleId ? last : undefined;
            return {
              titleId,
              cannot: next?.cannot ?? before?.cannot ?? noneRuledOut,
              versionId: next?.wouldPlay?.versionId ?? before?.versionId,
              wouldPlay: next?.wouldPlay,
            };
          });
        });
      });
    // The answer to an older question is dropped.
    return () => leaving.abort();
  }, [titleId, keptId, asked, audio, subtitles, limit]);

  // Where the answer took away what had focus, as Play giving way to the pill does, the primary button takes it.
  useLayoutEffect(() => {
    const had = focused.current;
    focused.current = null;
    if (!had || had.isConnected || document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(primaryButton)?.focus({ preventScroll: true });
  }, [answer]);

  function startsOn(): InUse {
    if (titleId === undefined) return fileDefaults(version);
    const wouldPlay = known?.wouldPlay;
    // Said of the version shown alone: after another is chosen, nothing until its own answer.
    if (!wouldPlay || wouldPlay.versionId !== version?.id) return {};
    return { audio: wouldPlay.selectedAudioTrackId, subtitles: wouldPlay.selectedSubtitleTrackId ?? subtitlesOff };
  }

  const starts = startsOn();
  return {
    cannot,
    named,
    version,
    asked,
    inUse: { audio: audio ?? starts.audio, subtitles: subtitles ?? starts.subtitles },
  };
}
