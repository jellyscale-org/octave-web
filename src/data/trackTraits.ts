import type { Track } from "../contract/models.ts";

// What names a track in another file, where its id means nothing: its language and what it is for.
export type TrackTraits = Pick<Track, "language" | "default" | "commentary" | "audioDescription" | "forced" | "hearingImpaired">;

// A kept choice: the track the server keeps, and what that track is where it is known, for a file that lacks it.
export interface KeptChoice {
  readonly trackId: string;
  readonly like?: TrackTraits;
}

export function traitsOf({ language, default: isDefault, commentary, audioDescription, forced, hearingImpaired }: Track): TrackTraits {
  return { language, default: isDefault, commentary, audioDescription, forced, hearingImpaired };
}
