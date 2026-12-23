import type { Track, Version } from "../contract/models.ts";
import { words } from "../words.ts";
import type { NamedTrack } from "./titleDetails.ts";

// Which subtitle tracks this browser can show: the one rule the title page's Subtitles choices and the player's share.
// The server sends a subtitle only as text it can turn into WebVTT, never a track of pictures, nor yet one from a file
// kept beside the film. Such a track is listed, but can't be chosen.

// Said under the track's name when it can't be chosen; none for a track that can.
export function subtitleNote(track: Track): string | undefined {
  if (!track.text) return words["tracks.subtitlesNotSupported"]();
  if (track.beside) return words["tracks.subtitlesNotAvailableYet"]();
  return undefined;
}

export function canChoose(track: Track): boolean {
  return subtitleNote(track) === undefined;
}

// A kept pick of a track this browser can't show is no pick, so no Play carries it.
export function choosablePick(versions: readonly Version[], trackId: string | undefined): string | undefined {
  const unshown = versions.some((version) => version.tracks?.some((track) => track.id === trackId && !canChoose(track)));
  return unshown ? undefined : trackId;
}

// How it plays says why for each track of pictures, by its own label, and that a text copy is there where one was read
// from it. Every track is given, so those reading alike are said once and a copy of any of them counts.
export function pictureSubtitleLines(subtitles: readonly NamedTrack[]): string[] {
  const lines = subtitles
    .filter(({ track }) => track.image && !track.text)
    .map(({ name }) => {
      const alike = subtitles.filter((other) => other.name === name).map((other) => other.track.id);
      const line = words["info.picturesNotShown"]({ name });
      const copied = subtitles.some(({ track }) => track.derivedFrom !== undefined && alike.includes(track.derivedFrom));
      return copied ? `${line} ${words["info.textCopyInList"]()}` : line;
    });
  return [...new Set(lines)];
}
