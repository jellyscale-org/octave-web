import { callServer } from "../signIn/client.ts";
import { switchingProfile } from "../signIn/profiles.ts";
import { words } from "../words.ts";
import { currentPerson } from "./people.ts";
import { noteGenreRowsWatched } from "./serverGenreRows.ts";
import { noteListsWatched } from "./useServerList.ts";
import { noteWatchChange } from "./titleChanges.ts";
import { inTurn } from "./watchQueue.ts";

export type WatchAction = "mark" | "unmark" | "remove";

// The one line for a change the server refused.
export function refusedWords(action: WatchAction): string {
  if (action === "unmark") return words["error.unmarkWatched"]();
  if (action === "remove") return words["error.removeFromContinue"]();
  return words["error.markWatched"]();
}

function ask(action: WatchAction, titleId: string) {
  if (action === "remove") return callServer("removeFromContinueWatching", { titleId });
  return callServer("setTitleWatched", { titleId, body: { watched: action === "mark" } });
}

// Nobody while the profile is being switched.
function acting(): string | undefined {
  return switchingProfile() ? undefined : currentPerson()?.id;
}

// Marks a film, an episode, a season or a show as watched or not watched, or takes what it stands for out of Continue
// watching, for the profile showing. Once the server has said yes, the lists and pages are asked again; Home's genre
// rows and a list of titles not watched yet, which stay as they are, take the one new fact instead.
// Changes go one at a time. "stale": one for this title is already on its way, or the profile is changing or has changed,
// so there is no answer to tell anyone.
// shortcut: a yes that comes while a switch of profile is out leaves the row as it was, even if that switch then fails;
// ask again once a failed switch ends if anyone ever meets it.
export async function changeWatching(action: WatchAction, titleId: string): Promise<"done" | "failed" | "stale"> {
  if (switchingProfile()) return "stale";
  const person = currentPerson()?.id;
  const answer = await inTurn(titleId, acting, () => ask(action, titleId));
  if (answer === "stale" || acting() !== person) return "stale";
  if (answer.kind !== "ok") return "failed";
  if (action !== "remove") {
    noteGenreRowsWatched(titleId, action === "mark");
    noteListsWatched(titleId, action === "mark");
  }
  noteWatchChange();
  return "done";
}
