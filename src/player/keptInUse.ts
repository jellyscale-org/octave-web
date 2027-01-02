import type { Playback } from "../contract/answers.ts";
import type { KeptChoice, TrackPicks } from "../contract/models.ts";
import type { Hints } from "./languageHints.ts";
import type { KeptIds } from "./playbackSessionTypes.ts";

// What Play's answer says of the sound and subtitles the profile keeps. Each word is open: one this release doesn't
// know says nothing.

// The kinds no pick of the viewer's settled, so the answer speaks of them.
export interface LeftToServer {
  readonly audio: boolean;
  readonly subtitles: boolean;
}

export function keptInUse(before: KeptIds, { keptChoice, selectedAudioTrackId, selectedSubtitleTrackId }: Playback, left: LeftToServer): KeptIds {
  const audio = keptChoice?.audio === "used" ? selectedAudioTrackId : undefined;
  const inUse = keptChoice?.subtitles === "used";
  const subtitles = inUse ? selectedSubtitleTrackId : undefined;
  const subtitlesOff = inUse && selectedSubtitleTrackId === undefined;
  return { ...before, ...(left.audio ? { audio } : {}), ...(left.subtitles ? { subtitles, subtitlesOff } : {}) };
}

export function subtitlesKept({ subtitleTrackId, subtitlesOff }: TrackPicks): Omit<KeptIds, "audio"> {
  return { subtitles: subtitleTrackId ?? undefined, subtitlesOff };
}

// A choice the title page saved and passed on by name, which Play's answer doesn't call kept.
export function savedInUse(before: KeptIds, saved: TrackPicks | undefined, named: { audio?: string; subtitles?: string; off: boolean }): KeptIds {
  if (saved === undefined) return before;
  const isSound = named.audio !== undefined && named.audio === saved.audioTrackId;
  const isSubtitle = named.subtitles === undefined ? named.off && saved.subtitlesOff : named.subtitles === saved.subtitleTrackId;
  return { ...before, ...(isSound ? { audio: named.audio } : {}), ...(isSubtitle ? subtitlesKept(saved) : {}) };
}

// The best match for a kept choice the server couldn't send.
export function notSent(keptChoice: KeptChoice | undefined, kind: "audio" | "subtitles"): string | undefined {
  if (keptChoice?.[kind] !== "not-delivered") return undefined;
  return kind === "audio" ? keptChoice.audioTrackId : keptChoice.subtitleTrackId;
}

// The languages that had a say: a kept choice in use comes before them.
export function hintsBeside(keptChoice: KeptChoice | undefined, { audio, subtitles }: Hints): Hints {
  return {
    ...(audio === undefined || keptChoice?.audio === "used" ? {} : { audio }),
    ...(subtitles === undefined || keptChoice?.subtitles === "used" ? {} : { subtitles }),
  };
}
