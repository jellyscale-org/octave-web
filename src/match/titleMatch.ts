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
  // `unsure`: refused only when asked whether the change was made, so it may have been.
  | { kind: "refused"; reason: string; unsure?: boolean }
  // Nothing says whether it changed.
  | { kind: "unknown" };

// The server stumbled on the way, so it may have made the change before it did.
const unsureReasons = new Set(["failed", "request-timed-out", "unavailable"]);

// These end the question of whether a change was made: asking again gets the same answer.
const checkRefusals = new Set(["title-not-found", "operator-required"]);

// The change under way for a title, by its id, which outlives the window it was made in.
const underWay = new Map<string, Promise<Outcome>>();

// The titles a change was asked for whose answer never came, until their match is read.
const inDoubt = new Set<string>();

// Whether an earlier change of this title may have been made, for all anyone here knows.
export function mayHaveChanged(titleId: string): boolean {
  return inDoubt.has(titleId);
}

async function readMatch(titleId: string, signal?: AbortSignal): Promise<CatalogResult<TitleMatch>> {
  const read = decoded(await callServer("getTitleMatch", { titleId, signal }), decodeTitleMatch);
  if (read.kind === "ok") inDoubt.delete(titleId);
  return read;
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
  if (read.kind === "refused" && checkRefusals.has(read.reason)) return { kind: "refused", reason: read.reason, unsure: true };
  return { kind: "unknown" };
}

function ask(titleId: string, matchVersion: string, choice: Choice): Promise<Answer> {
  if (choice === null) return callServer("resetTitleMatch", { titleId, query: { matchVersion } });
  return callServer("applyTitleMatch", { titleId, body: { providerId: choice, matchVersion } });
}

async function makeChange(titleId: string, matchVersion: string, choice: Choice): Promise<Outcome> {
  const answer = decoded(await ask(titleId, matchVersion, choice), decodeTitleMatch);
  if (answer.kind === "ok") return { kind: "changed", match: answer.value };
  if (answer.kind === "refused" && !unsureReasons.has(answer.reason)) return { kind: "refused", reason: answer.reason };
  inDoubt.add(titleId);
  return checkChange(titleId, choice);
}

export async function changeMatch(titleId: string, matchVersion: string, choice: Choice): Promise<Outcome> {
  const change = makeChange(titleId, matchVersion, choice);
  underWay.set(titleId, change);
  try {
    return await change;
  } finally {
    underWay.delete(titleId);
  }
}

// The match once no change is under way: until then what the server says of it may be about to end.
export async function readSettledMatch(titleId: string, signal: AbortSignal): Promise<CatalogResult<TitleMatch>> {
  await underWay.get(titleId);
  return readMatch(titleId, signal);
}
