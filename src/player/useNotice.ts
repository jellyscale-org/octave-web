import { useCallback, useEffect, useState } from "react";
import type { RefusedSound } from "./audioChoices.ts";
import type { PlayerTrack, Tracks } from "./engine.ts";
import type { LostSubtitles } from "./useLostSubtitles.ts";

const endsSoonMs = 10_000;
const noteMs = 6_000;

export interface NoticeHandle {
  // The one notice in the place; the warning that the film may stop always takes it from the other.
  readonly showing: "endsSoon" | "refusedSound" | "lostSubtitles" | "slowSubtitles" | "smallWindow" | undefined;
  // The subtitles the note about lost ones tells of.
  readonly lostTrack: string | undefined;
  // The subtitles still on their way.
  readonly slowTrack: string | undefined;
  // The warning has had its time on its own: it only comes and goes with the bar now, and is not announced again.
  readonly besideBar: boolean;
  // The sound the other notice tells of.
  readonly sound: RefusedSound | undefined;
  close(): void;
}

// The sound to tell of: none until the Play that replaces it has answered, so its words come whole. Once up they stay as
// they are, though the film starts again meanwhile.
export function soundToTell(telling: RefusedSound | undefined, refused: RefusedSound | undefined): RefusedSound | undefined {
  if (telling !== undefined && telling.id === refused?.id) return telling;
  return refused?.asking ? undefined : refused;
}

// The subtitles long on their way that are to be told of: none while a new Play is on its way, and none for signs and
// foreign speech the viewer didn't choose.
export function slowToTell(tracks: Tracks, chosen: string | undefined): PlayerTrack | undefined {
  if (!tracks.late?.slow || tracks.pendingSubtitleId !== undefined) return undefined;
  const row = tracks.subtitles.find((track) => track.id === tracks.late?.id);
  if (row?.forced && row.id !== chosen) return undefined;
  return row;
}

// Which of the quiet notes has the place when no warning does.
function noteShowing(sound: boolean, lost: boolean, slow: boolean, smallWindow: boolean): NoticeHandle["showing"] {
  if (sound) return "refusedSound";
  if (lost) return "lostSubtitles";
  if (slow) return "slowSubtitles";
  return smallWindow ? "smallWindow" : undefined;
}

// Which notice shows. The warning shows once on its own, then beside the bar while it lasts, and on its own again only
// when it comes anew (forecasts). An open menu may reach over the place, so nothing shows with one: a warning already
// shown comes back beside the bar, and one that came meanwhile waits for the menu to close. A sound that failed shows
// once, unless the open menu's row or the warning is there, and so do subtitles that didn't load. Subtitles long on
// their way are said once a track, and not at all where the menu's row or the warning is there when it falls due. That
// picture subtitles can't show in the small window is said once a play: it waits for the place, and shows only while the film is in that window.
export function useNotice({ endsSoon, forecasts, refusedSound, onSoundTold, lost, keptTold, slow, smallWindow, opened, menuOpen, bandShown }: {
  endsSoon: boolean;
  forecasts: number;
  refusedSound: RefusedSound | undefined;
  onSoundTold: ((id: string) => void) | undefined;
  // Each set of subtitles that didn't load, told one at a time.
  lost: readonly LostSubtitles[];
  // Those already told, where the page keeps them longer than this player lives.
  keptTold: Set<object> | undefined;
  // Subtitles that have been on their way long enough to say so.
  slow: { readonly id: string; readonly label: string } | undefined;
  // Picture subtitles are chosen and the film is in the small window, which can't draw them.
  smallWindow: boolean;
  opened: boolean;
  menuOpen: boolean;
  bandShown: boolean;
}): NoticeHandle {
  const [told, setTold] = useState(0);
  // A pointer on its way to Close shows the bar, so Close holds until the bar next hides.
  const [closed, setClosed] = useState(false);
  const [menuWasOpen, setMenuWasOpen] = useState(menuOpen);
  const [telling, setTelling] = useState<RefusedSound>();
  const [toldLost, setToldLost] = useState<ReadonlySet<object>>(() => new Set(keptTold));
  const [smallNote, setSmallNote] = useState<"untold" | "up" | "told">("untold");
  if (!endsSoon && told !== forecasts) setTold(forecasts);
  if (menuOpen !== menuWasOpen) {
    setMenuWasOpen(menuOpen);
    if (menuOpen) setTold(forecasts);
  }
  if (closed && (!endsSoon || !bandShown)) setClosed(false);

  const alone = endsSoon && told !== forecasts;
  const warning = alone || (endsSoon && bandShown && !closed);
  useEffect(() => {
    if (!alone || menuOpen) return;
    const timer = window.setTimeout(() => setTold(forecasts), endsSoonMs);
    return () => window.clearTimeout(timer);
  }, [alone, menuOpen, forecasts]);

  const overruled = menuOpen || warning;
  const sound = soundToTell(telling, opened ? refusedSound : undefined);
  if (sound !== telling) setTelling(sound);
  const soundId = sound?.id;
  // Overruled or not, a sound counts as told only once there is one to tell, never while its new Play is awaited.
  useEffect(() => {
    if (soundId === undefined) return;
    if (overruled) return onSoundTold?.(soundId);
    const timer = window.setTimeout(() => onSoundTold?.(soundId), noteMs);
    return () => window.clearTimeout(timer);
  }, [soundId, overruled, onSoundTold]);

  const due = opened ? lost.find((one) => !toldLost.has(one.failure)) : undefined;
  const failure = due?.failure;
  // A note about a sound has the place first: this one's time starts once it can be seen.
  const waiting = soundId !== undefined;
  useEffect(() => {
    if (failure === undefined) return;
    const tell = () => {
      keptTold?.add(failure);
      setToldLost((told) => new Set(told).add(failure));
    };
    if (overruled) return tell();
    if (waiting) return;
    const timer = window.setTimeout(tell, noteMs);
    return () => window.clearTimeout(timer);
  }, [failure, overruled, waiting]);

  const [toldSlow, setToldSlow] = useState<ReadonlySet<string>>(new Set());
  const [slowUp, setSlowUp] = useState<string>();
  // It waits behind the notes before it, and counts as told when the menu or the warning has its place.
  const slowDue = opened && slow !== undefined && !toldSlow.has(slow.id);
  if (slowDue && (overruled || (!sound && !failure))) {
    setToldSlow(new Set(toldSlow).add(slow.id));
    if (!overruled) setSlowUp(slow.id);
  }
  if (slowUp !== undefined && overruled) setSlowUp(undefined);
  useEffect(() => {
    if (slowUp === undefined) return;
    const timer = window.setTimeout(() => setSlowUp(undefined), noteMs);
    return () => window.clearTimeout(timer);
  }, [slowUp]);
  // Gone as soon as the subtitles come, so it never says they are loading while they show.
  const slowShowing = slow !== undefined && slow.id === slowUp;

  const smallDue = opened && smallWindow && !overruled && !sound && !failure && !slowShowing;
  if (smallDue && smallNote === "untold") setSmallNote("up");
  useEffect(() => {
    if (smallNote !== "up") return;
    const timer = window.setTimeout(() => setSmallNote("told"), noteMs);
    return () => window.clearTimeout(timer);
  }, [smallNote]);

  const close = useCallback(() => {
    setTold(forecasts);
    setClosed(true);
  }, [forecasts]);

  const notice = { besideBar: !alone, sound, lostTrack: due?.track, slowTrack: slow?.label, close };
  if (menuOpen) return { ...notice, showing: undefined };
  if (warning) return { ...notice, showing: "endsSoon" };
  return { ...notice, showing: noteShowing(sound !== undefined, failure !== undefined, slowShowing, smallDue && smallNote === "up") };
}
