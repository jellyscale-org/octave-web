import { decodePlayback, decodePlaybackDelivery, nextAction, type Playback, type PlaybackDelivery } from "../contract/answers.ts";
import type { Action, PlayRequest, PlaybackReport } from "../contract/models.ts";
import { callServer } from "../signIn/client.ts";
import { loadLanguages } from "../signIn/languages.ts";
import { decoded, type CatalogResult } from "./catalog.ts";
import { playbackLanding } from "./continueWatching.ts";
import { forecastsStop } from "./endsSoon.ts";
import { keptLanguages, type Languages } from "./languagePreferences.ts";
import { playbackEnds, playbackStarts } from "./titles.ts";

// Play, its reports and its end, through the one client. The answer's link is secret: nothing here keeps or logs it.

export type ReportResult =
  // endsSoon: this report's answer forecasts the conversion falling behind the film, so it may stop soon.
  // revision: how many times what plays has changed since Play, where the answer says.
  | { kind: "live"; endsSoon: boolean; revision?: number }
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
  if (answer.kind === "ok") return { kind: "live", endsSoon: forecastsStop(answer.endsSoon), revision: Number(answer.revision ?? 0) };
  if (answer.kind === "refused") return { kind: "refused", reason: answer.refusal.reason, action: nextAction(answer.refusal) };
  return { kind: "failed" };
}

// What the playback delivers now; nothing where it can't be read, which leaves it playing.
export async function playbackDelivery(playbackId: string): Promise<PlaybackDelivery | undefined> {
  const answer = decoded(await callServer("getPlaybackDelivery", { playbackId }), decodePlaybackDelivery);
  return answer.kind === "ok" ? answer.value : undefined;
}

// Whether the server answers about the playback at all, whatever it says: a refusal is still an answer.
export async function serverAnswers(playbackId: string): Promise<boolean> {
  const { kind } = await callServer("getPlaybackDelivery", { playbackId });
  return kind === "ok" || kind === "refused";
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

// The profile's languages as the server keeps them, for the hints on Play; none when they can't be read.
export async function playLanguages(signal: AbortSignal): Promise<Languages | undefined> {
  const kept = await loadLanguages(signal);
  return kept === null ? undefined : keptLanguages(kept);
}
