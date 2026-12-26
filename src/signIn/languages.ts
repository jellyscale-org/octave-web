import { decodeIdentity, decodeLanguagePreferences } from "../contract/answers.ts";
import type { LanguagePreferencesRequest } from "../contract/models.ts";
import { callServer } from "./client.ts";
import { readKey } from "./pageKey.ts";

// The languages of the profile this browser acts as, which the server keeps. Settings offers them only when identity
// names both operations, and the whole set is written each time.

export type LanguagesOffer = "offered" | "not-offered" | "failed";

// Whether this server keeps languages: identity names both operations.
export async function languagesOffered(signal: AbortSignal): Promise<LanguagesOffer> {
  const answer = await callServer("identity", { signal });
  if (answer.kind !== "ok") return "failed";
  try {
    const served = decodeIdentity(answer.body).versions.find((version) => version.version === "v1");
    const both = ["getLanguagePreferences", "setLanguagePreferences"].every((name) => served?.operations.includes(name));
    return both ? "offered" : "not-offered";
  } catch {
    return "failed";
  }
}

function readKept(body: unknown): LanguagePreferencesRequest | null {
  try {
    return decodeLanguagePreferences(body);
  } catch {
    return null;
  }
}

// What the server kept, or null when it can't be read.
export async function loadLanguages(signal: AbortSignal): Promise<LanguagePreferencesRequest | null> {
  const answer = await callServer("getLanguagePreferences", { signal });
  return answer.kind === "ok" ? readKept(answer.body) : null;
}

// What the server kept, or null when it kept nothing the viewer can rely on. Bound to the sign-in that asked, so a
// sign-in another tab made meanwhile never takes this page's choice.
export async function saveLanguages(kept: LanguagePreferencesRequest): Promise<LanguagePreferencesRequest | null> {
  const answer = await callServer("setLanguagePreferences", { body: kept, boundKey: readKey() ?? undefined });
  return answer.kind === "ok" ? readKept(answer.body) : null;
}
