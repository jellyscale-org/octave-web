import type { Track, Version } from "../contract/models.ts";
import { words } from "../words.ts";

// Which subtitle tracks this browser can show: the one rule the title page's Subtitles choices and the player's share.
// The server sends a subtitle as text turned into WebVTT, or a track of pictures as timed pictures the player draws.
// It can't yet send one from a file kept beside the film. A track it can't send is listed, but can't be chosen.

// Said under the track's name when it can't be chosen; none for a track that can.
export function subtitleNote(track: Track): string | undefined {
  if (!track.text && !track.image) return words["tracks.subtitlesNotSupported"]();
  if (track.beside) return words["tracks.subtitlesNotAvailableYet"]();
  return undefined;
}

export function canChoose(track: Track): boolean {
  return subtitleNote(track) === undefined;
}

// A screen reader's description of a track of pictures, which it can't read aloud and caption settings don't style.
export function subtitleDescription(track: Track): string | undefined {
  return track.image && !track.text && canChoose(track) ? words["tracks.subtitlesAsPictures"]() : undefined;
}

// A kept pick of a track this browser can't show is no pick, so no Play carries it.
export function choosablePick(versions: readonly Version[], trackId: string | undefined): string | undefined {
  const unshown = versions.some((version) => version.tracks?.some((track) => track.id === trackId && !canChoose(track)));
  return unshown ? undefined : trackId;
}
