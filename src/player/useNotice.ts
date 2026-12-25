import { useCallback, useEffect, useState } from "react";
import type { RefusedSound } from "./audioChoices.ts";
import type { LostSubtitles } from "./useLostSubtitles.ts";

const endsSoonMs = 10_000;
const noteMs = 6_000;

export interface NoticeHandle {
  // The one notice in the place; the warning that the film may stop always takes it from the other.
  readonly showing: "endsSoon" | "refusedSound" | "lostSubtitles" | "smallWindow" | undefined;
  // The subtitles the note about lost ones tells of.
  readonly lostTrack: string | undefined;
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

// Which of the quiet notes has the place when no warning does.
function noteShowing(sound: boolean, lost: boolean, smallWindow: boolean): NoticeHandle["showing"] {
  if (sound) return "refusedSound";
  if (lost) return "lostSubtitles";
  return smallWindow ? "smallWindow" : undefined;
}

// Which notice shows. The warning shows once on its own, then beside the bar while it lasts, and on its own again only
// when it comes anew (forecasts). An open menu may reach over the place, so nothing shows with one: a warning already
// shown comes back beside the bar, and one that came meanwhile waits for the menu to close. A sound that failed shows
// once, unless the open menu's row or the warning is there, and so do subtitles that didn't load. That these can't show
// in the small window is said once a play: it waits for the place, and shows only while the film is in that window.
export function useNotice({ endsSoon, forecasts, refusedSound, onSoundTold, lost, smallWindow, opened, menuOpen, bandShown }: {
  endsSoon: boolean;
  forecasts: number;
  refusedSound: RefusedSound | undefined;
  onSoundTold: ((id: string) => void) | undefined;
  // Each set of subtitles that didn't load, told one at a time.
  lost: readonly LostSubtitles[];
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
  const [toldLost, setToldLost] = useState<ReadonlySet<object>>(new Set());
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
    const tell = () => setToldLost((told) => new Set(told).add(failure));
    if (overruled) return tell();
    if (waiting) return;
    const timer = window.setTimeout(tell, noteMs);
    return () => window.clearTimeout(timer);
  }, [failure, overruled, waiting]);

  const smallDue = opened && smallWindow && !overruled && !sound && !failure;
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

  const notice = { besideBar: !alone, sound, lostTrack: due?.track, close };
  if (menuOpen) return { ...notice, showing: undefined };
  if (warning) return { ...notice, showing: "endsSoon" };
  return { ...notice, showing: noteShowing(sound !== undefined, failure !== undefined, smallDue && smallNote === "up") };
}
