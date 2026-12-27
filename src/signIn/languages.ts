import { decodeLanguagePreferences } from "../contract/answers.ts";
import type { LanguagePreferencesRequest } from "../contract/models.ts";
import { callServer } from "./client.ts";
import { readKey } from "./pageKey.ts";

// The languages of the profile this browser acts as, which the server keeps. The whole set is written each time.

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
