import { decodeTrackPicks } from "../contract/answers.ts";
import type { TrackPicks } from "../contract/models.ts";
import { callServer, type Answer } from "./client.ts";

// The sound and subtitles the signed-in profile keeps for a title, which Play applies by itself. Nothing where the
// answer can't be read; it is never taken as more than that.
function picksOf(answer: Answer): TrackPicks | undefined {
  if (answer.kind !== "ok") return undefined;
  try {
    return decodeTrackPicks(answer.body);
  } catch {
    return undefined;
  }
}

export async function loadTrackPicks(titleId: string, signal?: AbortSignal): Promise<TrackPicks | undefined> {
  return picksOf(await callServer("getTrackPicks", { titleId, ...(signal && { signal }) }));
}

// Replaces the whole choice, and answers it as kept.
export async function writeTrackPicks(titleId: string, picks: TrackPicks, signal: AbortSignal): Promise<TrackPicks | undefined> {
  return picksOf(await callServer("setTrackPicks", { titleId, body: picks, signal }));
}
