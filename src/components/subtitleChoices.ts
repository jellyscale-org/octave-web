import { canChoose, subtitleDescription, subtitleNote } from "../data/subtitleRule.ts";
import type { NamedTrack } from "../data/titleDetails.ts";
import type { Choice } from "./ChoiceMenu.tsx";

export const subtitlesOff = "off";

// Subtitles are off unless chosen, or, where nothing is said as for a sample, the file turns one on; never a track that
// can't be shown here.
export function chosenSubtitle(tracks: readonly NamedTrack[], chosen: string | undefined): string {
  if (chosen === subtitlesOff) return subtitlesOff;
  const choosable = tracks.filter((named) => canChoose(named.track));
  return (choosable.find((named) => named.track.id === chosen) ?? choosable.find((named) => named.track.default))?.track.id ?? subtitlesOff;
}

// A track that can't be chosen is listed with its note, as the player lists it.
function choiceOf(named: NamedTrack, chosen: string | undefined): Choice {
  const note = subtitleNote(named.track);
  const row = { id: named.track.id, label: named.name, selected: named.track.id === chosen, description: subtitleDescription(named.track) };
  return note === undefined ? row : { ...row, detail: note, disabled: true };
}

// The Subtitles choices: Off first, kept at the top however far the tracks scroll, then the tracks as named, marked
// where chosen.
export function subtitleChoices(tracks: readonly NamedTrack[], chosen: string | undefined, offLabel: string): Choice[] {
  if (tracks.length === 0) return [];
  return [
    { id: subtitlesOff, label: offLabel, selected: chosen === subtitlesOff, pinned: true },
    ...tracks.map((named) => choiceOf(named, chosen)),
  ];
}
