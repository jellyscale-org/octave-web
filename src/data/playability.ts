import { decodeIdentity, decodePlayabilityAnswer } from "../contract/answers.ts";
import type { DeviceStatement, PlayableHere, Version } from "../contract/models.ts";
import { callServer } from "../signIn/client.ts";

// The versions the server says can't play on this device, each with its reason.
export type CannotPlayHere = ReadonlyMap<string, string>;

export const noneRuledOut: CannotPlayHere = new Map();

// Only a plain no counts. A version left out, an empty list and an answer that can't be read leave it unknown, and
// unknown counts as playable: Play decides.
export function cannotPlayHere(body: unknown): CannotPlayHere {
  try {
    const noes = decodePlayabilityAnswer(body).versions.filter((version) => !version.playableHere.playable);
    return new Map(noes.map((version) => [version.id, version.playableHere.reason ?? ""]));
  } catch {
    return noneRuledOut;
  }
}

export async function askPlayability(titleId: string, device: DeviceStatement, signal: AbortSignal): Promise<CannotPlayHere> {
  const answer = await callServer("getTitlePlayability", { titleId, body: { device }, signal });
  return answer.kind === "ok" ? cannotPlayHere(answer.body) : noneRuledOut;
}

// What the server says of each version here, with its renditions; none when it can't be read.
export async function playabilityHere(titleId: string, device: DeviceStatement, signal: AbortSignal): Promise<ReadonlyMap<string, PlayableHere> | undefined> {
  const answer = await callServer("getTitlePlayability", { titleId, body: { device }, signal });
  if (answer.kind !== "ok") return undefined;
  try {
    return new Map(decodePlayabilityAnswer(answer.body).versions.map((version) => [version.id, version.playableHere]));
  } catch {
    return undefined;
  }
}

// The smallest data cap the server holds a playback under, where its identity says one.
export function minimumCapOf(body: unknown): number | undefined {
  try {
    const { versions } = decodeIdentity(body);
    const served = versions.find((version) => version.version === "v1") ?? versions.at(0);
    return served?.minimums?.["startPlayback"]?.["maxBitrate"];
  } catch {
    return undefined;
  }
}

export async function minimumCap(signal?: AbortSignal): Promise<number | undefined> {
  const answer = await callServer("identity", { signal });
  return answer.kind === "ok" ? minimumCapOf(answer.body) : undefined;
}

// The version a page shows where not the first listed: the viewer's choice while it is listed and can play, else the
// first that plays where the first listed can't.
export function versionShown(ready: readonly Version[], chosen: string | undefined, cannot: CannotPlayHere): string | undefined {
  const playable = ready.filter((version) => !cannot.has(version.id));
  if (playable.some((version) => version.id === chosen)) return chosen;
  const first = playable[0];
  return first === ready[0] ? undefined : first?.id;
}

// The version Play names: the one the viewer chose, or picked a track in. The app names none of its own, as that would
// switch off the server's choice of the version holding the saved language.
export function versionAsked(shown: string | undefined, chosen: string | undefined, pickedTrack: string | undefined): string | undefined {
  return shown === chosen || pickedTrack !== undefined ? shown : undefined;
}

export function nonePlays(ready: readonly Version[], cannot: CannotPlayHere): boolean {
  return ready.length > 0 && ready.every((version) => cannot.has(version.id));
}
