import { decodeIdentity, decodeLanguagePreferences } from "../contract/answers.ts";
import type { LanguagePreferences } from "../contract/models.ts";
import { callServer } from "./client.ts";

// The languages of the profile this browser acts as, which the server keeps. Octave asks only when identity names
// both operations, and writes the whole set each time.

export type LanguagesLoad =
  | { kind: "ok"; kept: LanguagePreferences }
  // This server doesn't keep languages: Settings shows no section.
  | { kind: "not-offered" }
  | { kind: "failed" };

async function offered(signal: AbortSignal): Promise<boolean | null> {
  const answer = await callServer("identity", { signal });
  if (answer.kind !== "ok") return null;
  try {
    const served = decodeIdentity(answer.body).versions.find((version) => version.version === "v1");
    return ["getLanguagePreferences", "setLanguagePreferences"].every((name) => served?.operations.includes(name));
  } catch {
    return null;
  }
}

function readKept(body: unknown): LanguagePreferences | null {
  try {
    return decodeLanguagePreferences(body);
  } catch {
    return null;
  }
}

export async function loadLanguages(signal: AbortSignal): Promise<LanguagesLoad> {
  const takes = await offered(signal);
  if (takes === null) return { kind: "failed" };
  if (!takes) return { kind: "not-offered" };
  const answer = await callServer("getLanguagePreferences", { signal });
  const kept = answer.kind === "ok" ? readKept(answer.body) : null;
  return kept === null ? { kind: "failed" } : { kind: "ok", kept };
}

// What the server kept, or null when it kept nothing the viewer can rely on.
export async function saveLanguages(kept: LanguagePreferences): Promise<LanguagePreferences | null> {
  const answer = await callServer("setLanguagePreferences", { body: kept });
  return answer.kind === "ok" ? readKept(answer.body) : null;
}
