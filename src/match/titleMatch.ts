import { decodeTitleMatch, decodeTitleMatchSuggestions } from "../contract/matchAnswers.ts";
import type { TitleMatch, TitleMatchSuggestions } from "../contract/models.ts";
import { decoded, type CatalogResult } from "../data/catalog.ts";
import { callServer, type Answer } from "../signIn/client.ts";

// What a title is matched to at the server, and changing it.

// The suggestion chosen, by its id, or null to let the server match the title by itself again.
export type Choice = string | null;

export type Outcome =
  | { kind: "changed"; match: TitleMatch }
  // The answer never came, and the match read since shows that nothing happened.
  | { kind: "unchanged"; match: TitleMatch }
  | { kind: "refused"; reason: string }
  // Nothing says whether it changed.
  | { kind: "unknown" };

// The server stumbled on the way, so it may have made the change before it did.
const unsureReasons = new Set(["failed", "request-timed-out", "unavailable"]);

export async function readMatch(titleId: string, signal?: AbortSignal): Promise<CatalogResult<TitleMatch>> {
  return decoded(await callServer("getTitleMatch", { titleId, signal }), decodeTitleMatch);
}

// What `query` finds, or with none what the server suggests for the title's own file.
export async function readSuggestions(titleId: string, query: string, signal: AbortSignal): Promise<CatalogResult<TitleMatchSuggestions>> {
  const asked = query === "" ? {} : { query: { q: query } };
  return decoded(await callServer("getTitleMatchSuggestions", { titleId, signal, ...asked }), decodeTitleMatchSuggestions);
}

function shows(match: TitleMatch, choice: Choice): boolean {
  if (choice === null) return !match.chosenByHand;
  return match.chosenByHand && match.currentMatch?.providerId === choice;
}

// Whether a change whose answer never came was made: only the match itself can say.
export async function checkChange(titleId: string, choice: Choice): Promise<Outcome> {
  const read = await readMatch(titleId);
  if (read.kind === "ok") return { kind: shows(read.value, choice) ? "changed" : "unchanged", match: read.value };
  if (read.kind === "refused" && read.reason === "title-not-found") return { kind: "refused", reason: read.reason };
  return { kind: "unknown" };
}

function ask(titleId: string, matchVersion: string, choice: Choice): Promise<Answer> {
  if (choice === null) return callServer("resetTitleMatch", { titleId, query: { matchVersion } });
  return callServer("applyTitleMatch", { titleId, body: { providerId: choice, matchVersion } });
}

export async function changeMatch(titleId: string, matchVersion: string, choice: Choice): Promise<Outcome> {
  const answer = decoded(await ask(titleId, matchVersion, choice), decodeTitleMatch);
  if (answer.kind === "ok") return { kind: "changed", match: answer.value };
  if (answer.kind === "refused" && !unsureReasons.has(answer.reason)) return { kind: "refused", reason: answer.reason };
  return checkChange(titleId, choice);
}
