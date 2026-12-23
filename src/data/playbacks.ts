import { decodeIdentity, decodePlayback, nextAction } from "../contract/answers.ts";
import type { Action, PlayRequest, Playback, PlaybackReport } from "../contract/models.ts";
import { callServer } from "../signIn/client.ts";
import { loadLanguages } from "../signIn/languages.ts";
import { namesTrackPicks } from "../signIn/trackPicks.ts";
import { decoded, type CatalogResult } from "./catalog.ts";
import { playbackLanding } from "./continueWatching.ts";
import { forecastsStop } from "./endsSoon.ts";
import { keptLanguages, type Languages } from "./languagePreferences.ts";
import { playbackEnds, playbackStarts } from "./titles.ts";

// Play, its reports and its end, through the one client. The answer's link is secret: nothing here keeps or logs it.

export type ReportResult =
  // endsSoon: this report's answer forecasts the conversion falling behind the film, so it may stop soon.
  | { kind: "live"; endsSoon: boolean }
  | { kind: "refused"; reason: string; action: Action }
  // No answer, or one the contract does not describe: the next report tries again.
  | { kind: "failed" };

// The titles each playback plays, so nothing of them is kept until it ends, and what to call once its end has landed.
const playing = new Map<string, { titles: readonly string[]; landed: () => void }>();

export async function startPlayback(request: PlayRequest): Promise<CatalogResult<Playback>> {
  const played = playbackStarts(request.titleId);
  const answer = decoded(await callServer("startPlayback", { body: request }), decodePlayback);
  if (answer.kind === "ok") playing.set(answer.value.id, { titles: played, landed: playbackLanding() });
  else playbackEnds(played);
  return answer;
}

export async function reportPlayback(playbackId: string, report: PlaybackReport, keepalive = false): Promise<ReportResult> {
  const answer = await callServer("reportPlayback", { playbackId, body: report, keepalive });
  if (answer.kind === "ok") return { kind: "live", endsSoon: forecastsStop(answer.endsSoon) };
  if (answer.kind === "refused") return { kind: "refused", reason: answer.refusal.reason, action: nextAction(answer.refusal) };
  return { kind: "failed" };
}

// The answer changes nothing the app does next, so it is not read.
export async function endPlayback(playbackId: string, keepalive = false): Promise<void> {
  const ending = playing.get(playbackId);
  playbackEnds(ending?.titles ?? []);
  playing.delete(playbackId);
  try {
    await callServer("endPlayback", { playbackId, keepalive });
  } finally {
    ending?.landed();
  }
}

// The exact tracks Play takes, as identity lists them, and whether it takes a stream's own lists in the device
// statement; a server that doesn't answer, or names none of them, takes none.
export interface PlayPicks {
  readonly audio: boolean;
  readonly subtitles: boolean;
  readonly streamLists: boolean;
  // Whether a cannotPlay entry may say which picture failed.
  readonly cannotPlayPicture: boolean;
  // Whether Play takes the profile's audio and subtitle languages as hints, and whether this server keeps them.
  readonly audioHint: boolean;
  readonly subtitleHint: boolean;
  readonly keepsLanguages: boolean;
  // Whether this server keeps each profile's audio and subtitle choice for a title.
  readonly keepsTrackPicks: boolean;
}

// What identity says Play takes. A server that doesn't answer, or answers what this release can't read, is an error,
// so the caller can ask again later instead of keeping that for the whole visit.
export async function playTakesPicks(signal: AbortSignal): Promise<PlayPicks> {
  const answer = await callServer("identity", { signal });
  if (answer.kind !== "ok") throw new Error("identity unavailable");
  const served = decodeIdentity(answer.body).versions.find((version) => version.version === "v1");
  const fields = served?.optionalFields?.["startPlayback"] ?? [];
  return {
    audio: fields.includes("audioTrackId"),
    subtitles: fields.includes("subtitleTrackId"),
    streamLists: fields.includes("device.hls"),
    cannotPlayPicture: fields.includes("device.cannotPlay.picture"),
    audioHint: fields.includes("preferredAudioLanguage"),
    subtitleHint: fields.includes("preferredSubtitleLanguage"),
    keepsLanguages: served?.operations.includes("getLanguagePreferences") === true,
    keepsTrackPicks: namesTrackPicks(served?.operations ?? []),
  };
}

// The profile's languages as the server keeps them, for the hints on Play; none when they can't be read.
export async function playLanguages(signal: AbortSignal): Promise<Languages | undefined> {
  const kept = await loadLanguages(signal);
  return kept === null ? undefined : keptLanguages(kept);
}
