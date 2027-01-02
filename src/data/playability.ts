import { decodePlayabilityAnswer } from "../contract/answers.ts";
import type { DeviceStatement, Version, WouldPlayAnswer, WouldPlayRequest } from "../contract/models.ts";
import { callServer } from "../signIn/client.ts";

// The versions the server says can't play on this device, each with its reason.
export type CannotPlayHere = ReadonlyMap<string, string>;

export const noneRuledOut: CannotPlayHere = new Map();

export interface Playability {
  readonly cannot: CannotPlayHere;
  // What Play would choose now; none where it would refuse.
  readonly wouldPlay?: WouldPlayAnswer;
}

// Only a plain no counts. A version left out, an empty list and an answer that can't be read leave it unknown, and
// unknown counts as playable: Play decides.
export function readPlayability(body: unknown): Playability {
  try {
    const { versions, wouldPlay } = decodePlayabilityAnswer(body);
    const noes = versions.filter((version) => !version.playableHere.playable);
    return { cannot: new Map(noes.map((version) => [version.id, version.playableHere.reason ?? ""])), wouldPlay };
  } catch {
    return { cannot: noneRuledOut };
  }
}

export async function askPlayability(titleId: string, device: DeviceStatement, wouldPlay: WouldPlayRequest, signal: AbortSignal): Promise<Playability | undefined> {
  const answer = await callServer("getTitlePlayability", { titleId, body: { device, wouldPlay }, signal });
  return answer.kind === "ok" ? readPlayability(answer.body) : undefined;
}

// The version a page shows where not the first listed: the viewer's choice while it is listed and can play, else the
// one Play would choose, else the first that plays where the first listed can't.
export function versionShown(ready: readonly Version[], chosen: string | undefined, cannot: CannotPlayHere, wouldPlay?: string): string | undefined {
  const playable = ready.filter((version) => !cannot.has(version.id));
  if (playable.some((version) => version.id === chosen)) return chosen;
  const first = playable.find((version) => version.id === wouldPlay) ?? playable[0];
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
