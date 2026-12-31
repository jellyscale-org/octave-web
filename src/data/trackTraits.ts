import type { Track } from "../contract/models.ts";
import { keptLineAtMost } from "./preferences.ts";
import { soundNames } from "./soundNames.ts";

// What names a track in another file, where its id means nothing: its language and what it is for.
export type TrackTraits = Pick<Track, "language" | "default" | "commentary" | "audioDescription" | "forced" | "hearingImpaired">
  // A commentary's first line without the number that tells equal ones apart, which tells one speaker's from another's.
  & { readonly line?: string };

// A kept choice: the track the server keeps, and what that track is where it is known, for a file that lacks it.
export interface KeptChoice {
  readonly trackId: string;
  readonly like?: TrackTraits;
}

// `among` is the tracks of the file holding this one, as an unnamed commentary reads by its place among them.
export function commentaryLine(track: Track, among: readonly Track[]): string | undefined {
  if (!track.commentary) return undefined;
  const sounds = among.filter((other) => other.kind === "audio");
  return soundNames(sounds).find((sound) => sound.track.id === track.id)?.line?.slice(0, keptLineAtMost);
}

export function traitsOf(track: Track, among: readonly Track[] = [track]): TrackTraits {
  const { language, default: isDefault, commentary, audioDescription, forced, hearingImpaired } = track;
  const line = commentaryLine(track, among);
  return { language, default: isDefault, commentary, audioDescription, forced, hearingImpaired, ...(line && { line }) };
}
