import { useEffect, useState } from "react";
import type { BrowseKind } from "./browse.ts";
import type { DisplayTitle } from "./display.ts";
import { answersEra, keptAnswers, leavesKept } from "./keptAnswers.ts";
import { listPage, listsFromServer, problemOf, type ListProblem } from "./serverLists.ts";

// What Home can show from the server today: each kind's newest titles. Without watch history there is no
// Continue watching, and the lists carry no date added, so films and shows can't share one row.

export type NewestShelf =
  | { status: "loading" }
  // `more` says the server holds titles after these, so the row's count isn't the library's.
  | { status: "ready"; titles: readonly DisplayTitle[]; more: boolean }
  | ListProblem;

type ReadyShelf = Extract<NewestShelf, { status: "ready" }>;

const rowSize = 20;
const keptShelves = keptAnswers<ReadyShelf>(2);

// A row already shown here shows at once while it is asked for again, and stays if asking again fails; Try again
// waits for the answer.
function keptShelf(kind: BrowseKind, attempt: number): ReadyShelf | undefined {
  if (!listsFromServer || attempt > 0) return undefined;
  return keptShelves.kept(kind);
}

// `attempt` changes to ask again.
export function useNewest(kind: BrowseKind, attempt: number): NewestShelf {
  const key = `${kind} ${attempt}`;
  const [answer, setAnswer] = useState<{ key: string; shelf: NewestShelf }>();

  useEffect(() => {
    let current = true;
    const era = answersEra();
    const showingKept = keptShelf(kind, attempt) !== undefined;
    void listPage(kind, { sort: "added", order: "desc", limit: rowSize }).then((result) => {
      if (!current) return;
      if (result.kind !== "ok") {
        const problem = problemOf(result);
        if (showingKept && leavesKept(problem)) return;
        keptShelves.forget(kind);
        return setAnswer({ key, shelf: problem });
      }
      const shelf: ReadyShelf = { status: "ready", titles: result.value.titles, more: result.value.next !== null };
      keptShelves.keep(kind, shelf, era);
      setAnswer({ key, shelf });
    });
    return () => {
      current = false;
    };
  }, [kind, key, attempt]);

  if (answer?.key === key) return answer.shelf;
  return keptShelf(kind, attempt) ?? { status: "loading" };
}
