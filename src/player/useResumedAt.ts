import { useEffect, useState } from "react";
import type { PlayerStart } from "./engine.ts";

// The place a film resumed at, for the bar to say until it hides. The words go only as the bar next shows, so the title
// beside them never moves while the bar can be seen.
export function useResumedAt(resumed: PlayerStart | undefined, starting: boolean, barShown: boolean): number | undefined {
  const [told, setTold] = useState<PlayerStart>();
  useEffect(() => {
    if (resumed && !starting && !barShown) setTold(resumed);
  }, [resumed, starting, barShown]);
  if (resumed === told && barShown) return undefined;
  return resumed?.at;
}
