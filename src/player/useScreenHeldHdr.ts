import { useEffect, useState } from "react";
import type { SessionAudio } from "./audioChoices.ts";
import { picturesIfScreenShowedHdr } from "./deviceStatement.ts";
import { screenHeldHdr } from "./screenHdr.ts";

// Asked as the Play lands, so How it plays has the answer by the time it opens. It is worked out from that Play's own
// statement, so HDR turned on meanwhile changes nothing until the next Play.
export function useScreenHeldHdr(audio: SessionAudio | undefined): boolean {
  const how = audio?.how;
  const stated = audio?.pictures;
  const [held, setHeld] = useState<SessionAudio["how"]>();
  useEffect(() => {
    if (!how || !stated) return;
    let current = true;
    void picturesIfScreenShowedHdr().then((ifHdr) => {
      // Only a browser that can draw HDR on a page ever says its screen shows it; Firefox's answer is always no.
      const pageShowsHdr = CSS.supports("dynamic-range-limit", "standard");
      if (current && screenHeldHdr(how, stated, ifHdr, pageShowsHdr)) setHeld(how);
    });
    return () => {
      current = false;
    };
  }, [how, stated]);
  return how !== undefined && held === how;
}
