import { callServer } from "../signIn/client.ts";
import { switchingProfile } from "../signIn/profiles.ts";
import { words } from "../words.ts";
import { currentPerson } from "./people.ts";
import { noteGenreRowsWatched } from "./serverGenreRows.ts";
import { noteTitleChange } from "./titleChanges.ts";

export type WatchAction = "mark" | "unmark" | "remove";

// The one line for a change the server refused.
export function refusedWords(action: WatchAction): string {
  if (action === "unmark") return words["error.unmarkWatched"]();
  if (action === "remove") return words["error.removeFromContinue"]();
  return words["error.markWatched"]();
}

// The titles with a change still on its way.
const changing = new Set<string>();

function ask(action: WatchAction, titleId: string) {
  if (action === "remove") return callServer("removeFromContinueWatching", { titleId });
  return callServer("setTitleWatched", { titleId, body: { watched: action === "mark" } });
}

// Marks a film, an episode, a season or a show as watched or not watched, or takes what it stands for out of Continue
// watching, for the profile showing. Once the server has said yes, the lists and pages are asked again; Home's genre
// rows, which stay as they are, take the one new fact instead.
// One change at a time for one title. "stale": one is already on its way, or the profile is changing or has changed, so
// there is no answer to tell anyone.
// shortcut: a yes that comes while a switch of profile is out leaves the row as it was, even if that switch then fails;
// ask again once a failed switch ends if anyone ever meets it.
export async function changeWatching(action: WatchAction, titleId: string): Promise<"done" | "failed" | "stale"> {
  if (switchingProfile() || changing.has(titleId)) return "stale";
  const person = currentPerson()?.id;
  changing.add(titleId);
  const answer = await ask(action, titleId);
  changing.delete(titleId);
  if (switchingProfile() || currentPerson()?.id !== person) return "stale";
  if (answer.kind !== "ok") return "failed";
  if (action !== "remove") noteGenreRowsWatched(titleId, action === "mark");
  noteTitleChange();
  return "done";
}
