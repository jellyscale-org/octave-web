import type { NamedTrack } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";
import { chosenSubtitle, subtitleChoices } from "./subtitleChoices.ts";
import { chosenTrack } from "./trackChoices.ts";

// A list a title's More opens in place of its rows, and the row that opens it.
export interface TitleList {
  key: "audio" | "subtitles" | "version" | "limit";
  label: string;
  // Said under the list's name, which then heads the choices and is their way back.
  note?: string;
  // What is in use, said on the row. None until the title's tracks arrive.
  value?: string;
  // With none the row only says what is in use. A lone sound is still listed, as its row cuts a long name.
  choices: readonly Choice[];
  // False where the browser couldn't keep the choice.
  onPick: (id: string) => boolean | void;
}

interface Tracks {
  audio: readonly NamedTrack[];
  subtitles: readonly NamedTrack[];
  chosenAudio: string | undefined;
  chosenSubtitles: string | undefined;
  onAudio: (id: string) => void;
  onSubtitles: (id: string) => void;
}

// Audio and Subtitles, as the version that will play has them; neither where it has no sound to name.
export function trackLists({ audio, subtitles, chosenAudio, chosenSubtitles, onAudio, onSubtitles }: Tracks): TitleList[] {
  const playing = chosenTrack(audio, chosenAudio);
  if (!playing) return [];
  const off = words["tracks.off"]();
  const subtitle = chosenSubtitle(subtitles, chosenSubtitles);
  const subtitleName = subtitles.find((named) => named.track.id === subtitle)?.name ?? off;
  return [
    {
      key: "audio",
      label: words["heading.audio"](),
      value: playing.name,
      choices: audio.map((named) => ({
        id: named.track.id, label: named.name, detail: named.detail, stacked: named.detail !== undefined, selected: named === playing,
      })),
      onPick: onAudio,
    },
    {
      key: "subtitles",
      label: words["heading.subtitles"](),
      value: subtitles.length === 0 ? words["details.noSubtitlesInFile"]() : subtitleName,
      choices: subtitleChoices(subtitles, subtitle, off),
      onPick: onSubtitles,
    },
  ];
}

// The same two while the tracks are on their way.
export function waitingTrackLists(): TitleList[] {
  const waiting = { choices: [], onPick: () => undefined };
  return [
    { key: "audio", label: words["heading.audio"](), ...waiting },
    { key: "subtitles", label: words["heading.subtitles"](), ...waiting },
  ];
}

// Version, where there is another to choose.
export function versionLists(versions: readonly Choice[], onPick: (id: string) => void): TitleList[] {
  if (versions.length < 2) return [];
  const inUse = versions.find((choice) => choice.selected) ?? versions[0];
  return [{ key: "version", label: words["heading.version"](), value: inUse?.label, choices: versions, onPick }];
}
