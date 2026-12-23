import { useCallback, useEffect, useState } from "react";
import type { RefusedSound } from "./audioChoices.ts";

const endsSoonMs = 10_000;
const refusedSoundMs = 6_000;

export interface NoticeHandle {
  // The one notice in the place; the warning that the film may stop always takes it from the other.
  readonly showing: "endsSoon" | "refusedSound" | undefined;
  // The warning has had its time on its own: it only comes and goes with the bar now, and is not announced again.
  readonly besideBar: boolean;
  close(): void;
}

// Which notice shows. The warning shows once on its own, then beside the bar while it lasts, and on its own again only
// when it comes anew (forecasts). A menu that covers the place hides it: one already shown comes back beside the bar, and
// one that came meanwhile waits for the menu to close. A sound that failed shows once, unless the open menu's row or the
// warning is there.
export function useNotice({ endsSoon, forecasts, refusedSound, onSoundTold, opened, menuOpen, covered, bandShown }: {
  endsSoon: boolean;
  forecasts: number;
  refusedSound: RefusedSound | undefined;
  onSoundTold: ((id: string) => void) | undefined;
  opened: boolean;
  menuOpen: boolean;
  covered: boolean;
  bandShown: boolean;
}): NoticeHandle {
  const [told, setTold] = useState(0);
  // A pointer on its way to Close shows the bar, so Close holds until the bar next hides.
  const [closed, setClosed] = useState(false);
  const [wasCovered, setWasCovered] = useState(covered);
  if (!endsSoon && told !== forecasts) setTold(forecasts);
  if (covered !== wasCovered) {
    setWasCovered(covered);
    if (covered) setTold(forecasts);
  }
  if (closed && (!endsSoon || !bandShown)) setClosed(false);

  const alone = endsSoon && told !== forecasts;
  const warning = alone || (endsSoon && bandShown && !closed);
  useEffect(() => {
    if (!alone || covered) return;
    const timer = window.setTimeout(() => setTold(forecasts), endsSoonMs);
    return () => window.clearTimeout(timer);
  }, [alone, covered, forecasts]);

  const soundId = refusedSound?.id;
  const overruled = menuOpen || warning;
  useEffect(() => {
    if (soundId === undefined) return;
    if (overruled) return onSoundTold?.(soundId);
    if (!opened) return;
    const timer = window.setTimeout(() => onSoundTold?.(soundId), refusedSoundMs);
    return () => window.clearTimeout(timer);
  }, [soundId, overruled, opened, onSoundTold]);

  const close = useCallback(() => {
    setTold(forecasts);
    setClosed(true);
  }, [forecasts]);

  const sound = soundId !== undefined && opened && !overruled;
  if (covered) return { showing: undefined, besideBar: endsSoon && !alone, close };
  if (warning) return { showing: "endsSoon", besideBar: !alone, close };
  return { showing: sound ? "refusedSound" : undefined, besideBar: endsSoon && !sound, close };
}
