import { callServer } from "../signIn/client.ts";
import { switchingProfile } from "../signIn/profiles.ts";
import { currentPerson } from "./people.ts";
import { noteTitleChange } from "./titleChanges.ts";

export type WatchAction = "mark" | "remove";

function ask(action: WatchAction, titleId: string) {
  if (action === "mark") return callServer("setTitleWatched", { titleId, body: { watched: true } });
  return callServer("removeFromContinueWatching", { titleId });
}

// Marks a film or an episode as watched, or takes what it stands for out of Continue watching, for the profile showing.
// The lists change only by asking the server again, once it has said yes. "stale": the profile is changing or has
// changed, so the answer is no one's to hear about.
// shortcut: a yes that comes while a switch of profile is out leaves the row as it was, even if that switch then fails;
// ask again once a failed switch ends if anyone ever meets it.
export async function changeWatching(action: WatchAction, titleId: string): Promise<"done" | "failed" | "stale"> {
  if (switchingProfile()) return "stale";
  const person = currentPerson()?.id;
  const answer = await ask(action, titleId);
  if (switchingProfile() || currentPerson()?.id !== person) return "stale";
  if (answer.kind !== "ok") return "failed";
  noteTitleChange();
  return "done";
}
