import type { How, Playback } from "../contract/answers.ts";
import type { CannotPlay } from "../contract/models.ts";
import { playingTrack } from "./audioChoices.ts";
import { soundStreamType } from "./deviceStatement.ts";
import { pictureStreamTypes } from "./videoCapabilities.ts";

// What a playback that failed on this browser names in cannotPlay: the narrowest part that is shown to have failed.

// Whether the browser positively takes every picture the stream carried and not its sound, each asked as a stream
// carries it. Anything short of that, such as a file's own sound (never named by codec), a codec with no type, both
// refused or both taken, or a browser that throws, shows nothing.
export function soundFailed(how: How, plays: (type: string) => boolean): boolean {
  const sound = how.sound.codec === undefined ? undefined : soundStreamType(how.sound.codec);
  const pictures = pictureStreamTypes(how.picture.codec);
  if (sound === undefined || pictures.length === 0) return false;
  try {
    return pictures.every(plays) && !plays(sound);
  } catch {
    return false;
  }
}

// The track that played, when only its sound is shown to have failed; otherwise the version, with the picture it was
// given when that was a re-encode, so the server never blames the film's own picture for it. A kept sound that played is
// then named too, as it may be what failed: the server converts a sound named, and sends any other as it is again.
export function failedEntries(playback: Playback, plays: (type: string) => boolean, keptSound: string | undefined): CannotPlay[] {
  const { versionId, how } = playback;
  const trackId = playingTrack(playback.audio);
  if (trackId !== undefined && soundFailed(how, plays)) return [{ versionId, trackId }];
  const version = { versionId, trackId: null, ...(how.picture.sent === "re-encoded" ? { picture: "re-encoded" } : {}) };
  return keptSound === undefined ? [version] : [version, { versionId, trackId: keptSound }];
}

export function isNamed(list: readonly CannotPlay[], entry: CannotPlay): boolean {
  return list.some((named) => named.versionId === entry.versionId && named.trackId === entry.trackId && named.picture === entry.picture);
}

// Drops the version's track entries from the list the app keeps, in place as every session shares it.
export function forgetTracks(list: CannotPlay[], versionId: string): void {
  list.splice(0, list.length, ...list.filter((entry) => entry.versionId !== versionId || entry.trackId === null));
}
