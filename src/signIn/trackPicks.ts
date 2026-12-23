import { decodeIdentity, decodeTrackPicks } from "../contract/answers.ts";
import type { TrackPicks } from "../contract/models.ts";
import { callServer, type Answer } from "./client.ts";

// The audio and subtitle tracks the signed-in profile keeps for a title, which the server stores and never applies
// to Play itself. Nothing where the answer can't be read; it is never taken as more than that.
function pairOf(answer: Answer): TrackPicks | undefined {
  if (answer.kind !== "ok") return undefined;
  try {
    return decodeTrackPicks(answer.body);
  } catch {
    return undefined;
  }
}

// Picks are kept only where identity names both reading and writing them.
export function namesTrackPicks(operations: readonly string[]): boolean {
  return operations.includes("getTrackPicks") && operations.includes("setTrackPicks");
}

export async function serverKeepsTrackPicks(): Promise<boolean> {
  const answer = await callServer("identity");
  if (answer.kind !== "ok") return false;
  try {
    return namesTrackPicks(decodeIdentity(answer.body).versions.find((version) => version.version === "v1")?.operations ?? []);
  } catch {
    return false;
  }
}

export async function loadTrackPicks(titleId: string, signal?: AbortSignal): Promise<TrackPicks | undefined> {
  return pairOf(await callServer("getTrackPicks", { titleId, ...(signal && { signal }) }));
}

// Replaces the whole pair, and answers it as kept.
export async function writeTrackPicks(titleId: string, pair: TrackPicks): Promise<TrackPicks | undefined> {
  return pairOf(await callServer("setTrackPicks", { titleId, body: pair }));
}
