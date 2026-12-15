import { useEffect, useState } from "react";
import type { TitleArt } from "../data/display.ts";
import { posterArt, wideArt } from "../data/posters.ts";
import { loadTitle } from "../data/titles.ts";
import { useViewer } from "../data/viewer.tsx";
import { nextAfter, type NextUp } from "./nextEpisode.ts";

// The episode after this one, worked out from its show's list. The show's page was open a moment ago, so its list is
// usually kept and nothing is asked for.
export function useNextUp(showId: string | undefined, episodeId: string | undefined): NextUp | undefined {
  const { historyOf } = useViewer();
  const [next, setNext] = useState<NextUp | undefined>(undefined);

  useEffect(() => {
    if (!showId || !episodeId) return;
    let current = true;
    void loadTitle(showId, historyOf).then((state) => {
      if (!current || state.status !== "ok" || state.details.kind !== "show") return;
      setNext(nextAfter(state.details.seasons, episodeId));
    });
    return () => {
      current = false;
    };
  }, [showId, episodeId, historyOf]);

  return next;
}

// An episode's own details carry no picture, so the player's scrim takes the show's: the same load above
// answers from the kept copy or the one already being asked for, and nothing new is asked for.
export function useShowArt(showId: string | undefined): TitleArt | undefined {
  const { historyOf } = useViewer();
  const [art, setArt] = useState<TitleArt | undefined>(undefined);

  useEffect(() => {
    if (!showId) return;
    let current = true;
    void loadTitle(showId, historyOf).then((state) => {
      if (!current || state.status !== "ok" || state.details.kind !== "show") return;
      setArt({ poster: posterArt(state.details.poster)?.poster, wide: wideArt(state.details.widePicture) });
    });
    return () => {
      current = false;
    };
  }, [showId, historyOf]);

  return art;
}
