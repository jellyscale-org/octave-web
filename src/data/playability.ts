import { decodePlayabilityAnswer } from "../contract/answers.ts";
import type { DeviceStatement, Version } from "../contract/models.ts";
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

// The version Play names: the viewer's choice while it is listed and can play. Else none while the first listed can
// play, since the server then chooses the best that plays.
export function versionNamed(ready: readonly Version[], chosen: string | undefined, cannot: CannotPlayHere): string | undefined {
  const playable = ready.filter((version) => !cannot.has(version.id));
  if (playable.some((version) => version.id === chosen)) return chosen;
  const first = playable[0];
  return first === ready[0] ? undefined : first?.id;
}

export function nonePlays(ready: readonly Version[], cannot: CannotPlayHere): boolean {
  return ready.length > 0 && ready.every((version) => cannot.has(version.id));
}
