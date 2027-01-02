import { primaryLanguage } from "../../src/player/labels.ts";

// What a profile keeps for a title, and the track of a version it stands for, as jellyscale's contract lays it out: the
// kept track itself, else one in its language that is for the same thing.
type Track = Record<string, unknown>;

export interface KeptPicks {
  audioTrackId: string | null;
  subtitleTrackId: string | null;
  subtitlesOff: boolean;
}

export const nothingKept: KeptPicks = { audioTrackId: null, subtitleTrackId: null, subtitlesOff: false };

const purposes = ["commentary", "audioDescription", "forced", "hearingImpaired"];

function alike(first: Track, second: Track): boolean {
  const language = (track: Track) => primaryLanguage(typeof track.language === "string" ? track.language : undefined);
  return first.kind === second.kind && language(first) === language(second) && purposes.every((purpose) => first[purpose] === second[purpose]);
}

export function matchOf(tracks: readonly Track[], kept: Track | undefined): Track | undefined {
  if (kept === undefined) return undefined;
  return tracks.find((track) => track.id === kept.id) ?? tracks.find((track) => alike(track, kept));
}

// What a save leaves kept; nothing where it is refused. A film keeps no commentary: its sound stays as it was kept.
export function keptAfter(body: Record<string, unknown> | null, before: KeptPicks, leavesSound: (trackId: string) => boolean): KeptPicks | undefined {
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const subtitleTrackId = text(body?.subtitleTrackId);
  const subtitlesOff = body?.subtitlesOff === true;
  if (!body || (subtitlesOff && subtitleTrackId !== null)) return undefined;
  const sound = text(body.audioTrackId);
  return { audioTrackId: sound !== null && leavesSound(sound) ? before.audioTrackId : sound, subtitleTrackId, subtitlesOff };
}
