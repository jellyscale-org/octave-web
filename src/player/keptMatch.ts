import type { Track } from "../contract/models.ts";
import { canChoose } from "../data/subtitleRule.ts";
import { commentaryLine, type KeptChoice, type TrackTraits } from "../data/trackTraits.ts";
import { primaryLanguage } from "./labels.ts";

// Which of a file's tracks a kept choice stands for. Only where the choice's traits come from matters here, not how
// they got there.

// A kept choice never lands on a text copy, nor on a subtitle this browser can't show.
function mayKeep(track: Track): boolean {
  return track.kind === "audio" || (track.derivedFrom === undefined && canChoose(track));
}

function samePurpose(track: Track, like: TrackTraits): boolean {
  return track.commentary === like.commentary && track.audioDescription === like.audioDescription
    && track.forced === like.forced && track.hearingImpaired === like.hearingImpaired;
}

function closest(tracks: readonly Track[], like: TrackTraits): Track | undefined {
  const language = primaryLanguage(like.language);
  if (language === undefined) return undefined;
  const alike = tracks.filter((track) => primaryLanguage(track.language) === language && samePurpose(track, like));
  const exact = alike.filter((track) => track.language?.toLowerCase() === like.language?.toLowerCase());
  const nearest = exact.length > 0 ? exact : alike;
  if (like.commentary) return alike.find((track) => commentaryLine(track, tracks) === like.line) ?? nearest[0];
  // A subtitle of text follows the viewer's caption style, so it is taken before one of pictures.
  const written = nearest.filter((track) => track.text);
  const preferred = written.length > 0 ? written : nearest;
  return preferred.find((track) => track.default === like.default) ?? preferred[0];
}

// The kept track's id where a version lists it, else the first version's track of the same language and purpose.
// Versions hold tracks of one kind, audio or subtitle.
export function keptMatch(kept: KeptChoice | undefined, versions: readonly (readonly Track[])[]): string | undefined {
  if (!kept) return undefined;
  const listed = versions.flat().find((track) => track.id === kept.trackId);
  if (listed) return mayKeep(listed) ? listed.id : undefined;
  const { like } = kept;
  if (!like) return undefined;
  return versions.map((tracks) => closest(tracks.filter(mayKeep), like)).find((track) => track !== undefined)?.id;
}
