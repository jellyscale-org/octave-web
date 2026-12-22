import { decodeTrackPicks } from "../contract/answers.ts";
import { callServer } from "./client.ts";

// The audio track the signed-in profile keeps for a title, which the server stores and never applies to Play itself.
// None when nothing is kept or the answer can't be read; the server's own answer is never taken as more than that.
export async function loadKeptAudio(titleId: string, signal: AbortSignal): Promise<string | undefined> {
  const answer = await callServer("getTrackPicks", { titleId, signal });
  if (answer.kind !== "ok") return undefined;
  try {
    return decodeTrackPicks(answer.body).audioTrackId ?? undefined;
  } catch {
    return undefined;
  }
}
