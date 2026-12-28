import { decodeIdentity, decodeMe, decodeWebDevice } from "../contract/answers.ts";
import { callServer, type Answer } from "./client.ts";

// What the session reads from the server's answers: who is signed in and as which profile, when, whether a server
// answers, and the words a failed answer shows.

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

export interface Account {
  // The account's own name, or null when it has none.
  accountName: string | null;
  // Whether this person runs the server, and so may correct what it holds.
  isOperator: boolean;
}

// Undefined when the answer can't be read.
export function accountOf(body: unknown): Account | undefined {
  try {
    const { accountName = null, isOperator } = decodeMe(body);
    return { accountName, isOperator };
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

export type Offer = { kind: "problem"; notice: SessionNotice } | { kind: "offered" };

// Whether a jellyscale answers at this address, asked before the browser leaves its page to sign in.
export function offerOf(answer: Answer): Offer {
  if (answer.kind !== "ok") return { kind: "problem", notice: problemOf(answer) };
  try {
    decodeIdentity(answer.body);
    return { kind: "offered" };
  } catch {
    return { kind: "problem", notice: { kind: "foreign" } };
  }
}
