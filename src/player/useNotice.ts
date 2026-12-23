import { useCallback, useEffect, useState } from "react";
import type { RefusedSound } from "./audioChoices.ts";

const endsSoonMs = 10_000;
const refusedSoundMs = 6_000;

export interface NoticeHandle {
  // The one notice in the place; the warning that the film may stop always takes it from the other.
  readonly showing: "endsSoon" | "refusedSound" | undefined;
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

// Which notice shows. The warning shows once on its own, then beside the bar while it lasts, and on its own again only
// when it comes anew (forecasts). An open menu may reach over the place, so nothing shows with one: a warning already
// shown comes back beside the bar, and one that came meanwhile waits for the menu to close. A sound that failed shows
// once, unless the open menu's row or the warning is there.
export function useNotice({ endsSoon, forecasts, refusedSound, onSoundTold, opened, menuOpen, bandShown }: {
  endsSoon: boolean;
  forecasts: number;
  refusedSound: RefusedSound | undefined;
  onSoundTold: ((id: string) => void) | undefined;
  opened: boolean;
  menuOpen: boolean;
  bandShown: boolean;
}): NoticeHandle {
  const [told, setTold] = useState(0);
  // A pointer on its way to Close shows the bar, so Close holds until the bar next hides.
  const [closed, setClosed] = useState(false);
  const [menuWasOpen, setMenuWasOpen] = useState(menuOpen);
  const [telling, setTelling] = useState<RefusedSound>();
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
    const timer = window.setTimeout(() => onSoundTold?.(soundId), refusedSoundMs);
    return () => window.clearTimeout(timer);
  }, [soundId, overruled, onSoundTold]);

  const close = useCallback(() => {
    setTold(forecasts);
    setClosed(true);
  }, [forecasts]);

  const besideBar = !alone;
  if (menuOpen) return { showing: undefined, besideBar, sound, close };
  if (warning) return { showing: "endsSoon", besideBar, sound, close };
  return { showing: sound && "refusedSound", besideBar, sound, close };
}
