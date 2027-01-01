import { useEffect, useState } from "react";
import type { BrowseKind } from "./browse.ts";
import { filmGenres, showGenres } from "./catalog.ts";
import { answersEra, keptAnswers } from "./keptAnswers.ts";
import { listsFromServer } from "./serverLists.ts";
import { cleanName } from "./untrusted.ts";

// What each kind can be narrowed to, kept so a return to its page draws Genre at once.
const keptGenres = keptAnswers<readonly string[]>(2, { throughMarks: true });

// The genres the viewer's films, or shows, carry, as the library writes them, A to Z. None while they are not known, and
// none when they can't be loaded.
export function useGenres(kind: BrowseKind): readonly string[] {
  const [genres, setGenres] = useState(() => keptGenres.kept(kind) ?? []);
  useEffect(() => {
    if (!listsFromServer) return;
    let left = false;
    async function load() {
      const askedIn = answersEra();
      const answer = await (kind === "films" ? filmGenres() : showGenres());
      if (answer.kind !== "ok") return;
      // A genre with nothing readable in its name could not be told from the others.
      const named = answer.value.filter((genre) => cleanName(genre) !== "");
      keptGenres.keep(kind, named, askedIn);
      if (!left) setGenres(named);
    }
    void load();
    return () => {
      left = true;
    };
  }, [kind]);
  return genres;
}
