import { useEffect, useState } from "react";
import type { Tracks } from "./engine.ts";
import { withTitleSubtitles, type SubtitleChoice } from "./subtitleChoices.ts";

export interface LostSubtitles {
  // The engine's own record of the failure, a new one for each, so each is told once.
  readonly failure: object;
  readonly track: string;
  // The subtitles that show in place of ones the server didn't send.
  readonly instead?: string;
}

// The player's tracks with the title's subtitles in them, and each that didn't load: one the player failed to fetch,
// one a Play was refused, and signs a Play didn't bring. The viewer's own pick of one that failed goes, so later Plays
// say Off as the screen does; one they didn't pick sets no Off. A track the server can't deliver stays shut for the
// rest of the play. onNotLoaded hears of any that failed to load.
export function useLostSubtitles(engineTracks: Tracks, choice: SubtitleChoice | undefined, onNotLoaded?: (id: string) => void): { tracks: Tracks; lost: readonly LostSubtitles[] } {
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(new Set());
  const failed = engineTracks.notLoaded?.kind === "subtitles" ? engineTracks.notLoaded : undefined;
  const dropped = failed && choice?.chosenId;
  const gone = failed?.unavailable ? choice?.pickedId : undefined;
  const refused = choice?.undeliverable;
  const shut = [gone, refused?.id].filter((id): id is string => id !== undefined && !unavailable.has(id));
  if (shut.length > 0) setUnavailable(new Set([...unavailable, ...shut]));
  useEffect(() => {
    if (failed && choice?.pickedId !== undefined) onNotLoaded?.(choice.pickedId);
  }, [failed]);
  useEffect(() => {
    // Another pick on its way replaces this one by itself, and dropping it here would cancel that one.
    if (dropped !== undefined && choice?.pendingId === undefined) choice?.choose(undefined, () => undefined, true);
  }, [dropped]);
  const tracks = withTitleSubtitles(engineTracks, choice, unavailable);
  const lost: LostSubtitles[] = [];
  if (failed) {
    // A failed pick says so on the title's own row, whose name is the one to tell; any other failure keeps the menu's.
    const row = tracks.notLoaded ? undefined : tracks.subtitles.find((track) => track.id === choice?.pickedId);
    lost.push({ failure: failed, track: row?.label ?? failed.choice });
  }
  for (const told of [refused, choice?.missed]) {
    const row = tracks.subtitles.find((track) => track.id === told?.id);
    const showing = tracks.subtitles.find((track) => track.id === tracks.subtitleId && track.id !== told?.id);
    if (told && row) lost.push({ failure: told, track: row.label, instead: showing?.label });
  }
  return { tracks, lost };
}
