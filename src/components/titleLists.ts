import type { Version } from "../contract/models.ts";
import { keepPick, type TrackKind } from "../data/keptPicks.ts";
import { namedTracks, sayingOriginal } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";
import { subtitleChoices, subtitlesOff } from "./subtitleChoices.ts";

// A list a title's More opens in place of its rows, and the row that opens it.
export interface TitleList {
  key: "audio" | "subtitles" | "version" | "limit";
  label: string;
  // Said under the list's name, which then heads the choices and is their way back.
  note?: string;
  // What is in use, said on the row. None until it is known.
  value?: string;
  // With none the row only says what is in use. A lone sound is still listed, as its row cuts a long name.
  choices: readonly Choice[];
  // False where the browser couldn't keep the choice.
  onPick: (id: string) => boolean | void;
}

interface Tracks {
  // The version that will play.
  version: Version | undefined;
  // What its Play starts on, where that is known.
  inUse: { audio?: string; subtitles?: string };
  // What a pick is kept for, the film or the whole show; none for a sample.
  keptId: string | undefined;
  onAudio: (id: string) => void;
  onSubtitles: (id: string) => void;
}

// Audio and Subtitles, as the version that will play has them; neither where it has no sound to name.
export function trackLists({ version, inUse, keptId, onAudio, onSubtitles }: Tracks): TitleList[] {
  const listed = version?.tracks ?? [];
  const sounds = namedTracks(version, "audio").map((named) => ({ ...named, name: sayingOriginal(named.name, named.track, listed) }));
  if (sounds.length === 0) return [];
  const subtitles = namedTracks(version, "subtitle", undefined, [inUse.subtitles]);
  const off = words["tracks.off"]();
  const subtitleName = inUse.subtitles === subtitlesOff ? off : subtitles.find((named) => named.track.id === inUse.subtitles)?.name;

  // Kept as the player keeps it.
  function keep(kind: TrackKind, id: string) {
    const track = listed.find((item) => item.id === id);
    if (keptId !== undefined) void keepPick(keptId, kind, id === subtitlesOff ? "off" : (track ?? null));
  }

  return [
    {
      key: "audio",
      label: words["heading.audio"](),
      value: sounds.find((named) => named.track.id === inUse.audio)?.name,
      choices: sounds.map(({ track, name, detail }) => ({
        id: track.id, label: name, detail, stacked: detail !== undefined, selected: track.id === inUse.audio,
      })),
      onPick: (id) => {
        onAudio(id);
        keep("audio", id);
      },
    },
    {
      key: "subtitles",
      label: words["heading.subtitles"](),
      value: subtitles.length === 0 ? words["details.noSubtitlesInFile"]() : subtitleName,
      choices: subtitleChoices(subtitles, inUse.subtitles, off),
      onPick: (id) => {
        onSubtitles(id);
        keep("subtitle", id);
      },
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
