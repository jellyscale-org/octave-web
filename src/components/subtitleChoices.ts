import type { NamedTrack } from "../data/titleDetails.ts";
import type { Choice } from "./ChoiceMenu.tsx";

export const subtitlesOff = "off";

// Subtitles are off unless chosen, or the file turns one on.
export function chosenSubtitle(tracks: readonly NamedTrack[], chosen: string | undefined): string {
  if (chosen === subtitlesOff) return subtitlesOff;
  return (tracks.find((named) => named.track.id === chosen) ?? tracks.find((named) => named.track.default))?.track.id ?? subtitlesOff;
}

// The Subtitles choices: Off first, kept at the top however far the tracks scroll, then the tracks as named, marked
// where chosen.
export function subtitleChoices(tracks: readonly NamedTrack[], chosen: string, offLabel: string): Choice[] {
  if (tracks.length === 0) return [];
  return [
    { id: subtitlesOff, label: offLabel, selected: chosen === subtitlesOff, pinned: true },
    ...tracks.map((named) => ({ id: named.track.id, label: named.name, selected: named.track.id === chosen })),
  ];
}
