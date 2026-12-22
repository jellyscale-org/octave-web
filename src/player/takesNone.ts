import type { PlayPicks } from "../data/playbacks.ts";

// What Play takes when identity can't say: no exact track, no stream lists and no language hint.
export const takesNone: PlayPicks = { audio: false, subtitles: false, streamLists: false, cannotPlayPicture: false, audioHint: false, subtitleHint: false, keepsLanguages: false, keepsTrackPicks: false };
