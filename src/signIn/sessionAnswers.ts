import { decodeIdentity, decodeMe, decodeWebDevice } from "../contract/answers.ts";
import { callServer, type Answer } from "./client.ts";

// What the session reads from the server's answers: who is signed in and as which profile, when, whether the server
// signs a browser in, and the words a failed answer shows.

export type SessionNotice =
  | { kind: "signed-out" }
  | { kind: "ended" }
  | { kind: "refused"; reason: string; action: string }
  | { kind: "failed" }
  | { kind: "no-answer" }
  | { kind: "foreign" }
  | { kind: "storage-blocked" };

export function problemOf(answer: Answer): SessionNotice {
  if (answer.kind === "no-answer") return { kind: "no-answer" };
  if (answer.kind === "refused") return { kind: "refused", reason: answer.refusal.reason, action: answer.refusal.action };
  return { kind: "foreign" };
}

// Who is signed in, and as which of the account's profiles: nothing shows until both are known.
export interface Answers {
  me: Answer;
  profiles: Answer | null;
}

export async function askWho(signal?: AbortSignal): Promise<Answers> {
  const me = await callServer("me", { signal, ownEnd: true });
  if (me.kind !== "ok") return { me, profiles: null };
  return { me, profiles: await callServer("listProfiles", { signal, ownEnd: true }) };
}

// The account's own name, or null when it has none; undefined when the answer can't be read.
export function accountNameOf(body: unknown): string | null | undefined {
  try {
    return decodeMe(body).accountName ?? null;
  } catch {
    return undefined;
  }
}

export function signedInAtOf(body: unknown): number | null {
  try {
    const time = Date.parse(decodeWebDevice(body).device.signedInAt);
    return Number.isFinite(time) ? time : Date.now();
  } catch {
    return null;
  }
}

export type Offer = { kind: "problem"; notice: SessionNotice } | { kind: "offered"; proveFor: boolean };

// Whether the server signs in a browser, and whether it also proves who the person is for a TV in the same trip.
export function offerOf(answer: Answer): Offer {
  if (answer.kind !== "ok") return { kind: "problem", notice: problemOf(answer) };
  try {
    const version = decodeIdentity(answer.body).versions.find((served) => served.version === "v1");
    const offers = version !== undefined && ["webSignIn", "finishWebSignIn"].every((name) => version.operations.includes(name));
    if (!offers) return { kind: "problem", notice: { kind: "refused", reason: "not-offered", action: "ask-operator" } };
    return { kind: "offered", proveFor: version.optionalFields?.["webSignIn"]?.includes("proveFor") === true };
  } catch {
    return { kind: "problem", notice: { kind: "foreign" } };
  }
}
