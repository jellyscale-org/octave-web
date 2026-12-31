import type { Track, TrackDelivery } from "../contract/models.ts";
import type { VersionTracks } from "./languageHints.ts";
import { primaryLanguage } from "./labels.ts";

// A playback the server moved to another version of the film, whose tracks have ids of their own.

// The delivery answer names only the sound that plays.
export function soleSound(trackId: string | null): TrackDelivery[] {
  return trackId === null ? [] : [{ trackId, delivery: "in-stream", fileOrder: null, reason: null }];
}

// A sound still in force goes by its id in the version moved to. One nobody asked for is not asked for from here on.
export function sameSound(inForce: string | undefined, playing: string | null): string | undefined {
  if (inForce === undefined) return undefined;
  return playing ?? undefined;
}

function alike(track: Track, like: Track): boolean {
  return primaryLanguage(track.language) === primaryLanguage(like.language) && track.forced === like.forced
    && track.hearingImpaired === like.hearingImpaired && track.commentary === like.commentary
    && Boolean(track.audioDescription) === Boolean(like.audioDescription)
    && (track.derivedFrom === undefined) === (like.derivedFrom === undefined);
}

// A version's own track like this one, maybe under another id: the server keeps the subtitle it sends through a move, and
// a Picture limit asks another version for a saved sound or kept subtitle.
export function sameSubtitle(versions: readonly VersionTracks[] | undefined, id: string | undefined, versionId: string): string | undefined {
  const was = versions?.flatMap((version) => version.tracks).find((track) => track.id === id);
  const listed = versions?.find((version) => version.versionId === versionId)?.tracks;
  if (!was || !listed) return id;
  return (listed.find((track) => track.id === id) ?? listed.find((track) => alike(track, was)))?.id;
}
