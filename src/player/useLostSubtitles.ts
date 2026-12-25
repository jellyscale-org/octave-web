import { useEffect, useState } from "react";
import type { Tracks } from "./engine.ts";
import { withTitleSubtitles, type SubtitleChoice } from "./subtitleChoices.ts";

export interface LostSubtitles {
  // The engine's own record of the failure, a new one for each, so each is told once.
  readonly failure: object;
  readonly track: string;
}

// The player's tracks with the title's subtitles in them, and what became of one that didn't load. A track the server
// can't deliver stays shut for the rest of the play, and its pick goes, so no later Play asks for it with another.
export function useLostSubtitles(engineTracks: Tracks, choice: SubtitleChoice | undefined): { tracks: Tracks; lost: LostSubtitles | undefined } {
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(new Set());
  const failed = engineTracks.notLoaded?.kind === "subtitles" ? engineTracks.notLoaded : undefined;
  const gone = failed?.unavailable ? choice?.pickedId : undefined;
  if (gone !== undefined && !unavailable.has(gone)) setUnavailable(new Set(unavailable).add(gone));
  useEffect(() => {
    // Another pick on its way replaces this one by itself, and dropping it here would cancel that one.
    if (gone !== undefined && choice?.pendingId === undefined) choice?.choose(undefined, () => undefined, true);
  }, [gone]);
  const tracks = withTitleSubtitles(engineTracks, choice, unavailable);
  if (!failed) return { tracks, lost: undefined };
  // A failed pick says so on the title's own row, whose name is the one to tell; any other failure keeps the menu's.
  const row = tracks.notLoaded ? undefined : tracks.subtitles.find((track) => track.id === choice?.pickedId);
  return { tracks, lost: { failure: failed, track: row?.label ?? failed.choice } };
}
