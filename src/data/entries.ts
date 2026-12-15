// Every history entry carries the choice of who's watching it was made under, and nothing else of anyone's,
// so Back and Forward can tell a page from an earlier choice. An entry with no choice draws Home.
export interface Entry {
  key?: string;
  who?: string;
}

let currentChoice = () => "";
// Entries Octave didn't write (an address typed or a bookmark opened in this page), by the browser's own key,
// with the choice they arrived under. Memory only: after a reload they draw Home.
const arrivals = new Map<string, string>();

function browserKey(): string | undefined {
  return window.navigation?.currentEntry?.key;
}

export function entry(): Entry | null {
  return window.history.state;
}

// The choice the current entry was made under, if anything says.
export function choiceOf(): string | undefined {
  const stamp = entry()?.who;
  if (stamp !== undefined) return stamp;
  const key = browserKey();
  return key === undefined ? undefined : arrivals.get(key);
}

// The page stays, and now belongs to the choice just made.
export function restamp(): void {
  window.history.replaceState(entry(), "");
}

export function stampEntries(choice: () => string): void {
  currentChoice = choice;
  // Stamped as Octave writes it, so no later write races a navigation already under way.
  for (const method of ["pushState", "replaceState"] as const) {
    const write = window.history[method].bind(window.history);
    window.history[method] = (state: unknown, unused: string, url?: string | URL | null) => {
      const fields = typeof state === "object" && state !== null ? state : {};
      write({ ...fields, who: currentChoice() }, unused, url);
    };
  }
  // A new entry belongs to the choice it arrives under; Back and Forward make none, so they never tag one.
  window.navigation?.addEventListener("currententrychange", (event) => {
    if (event.navigationType !== "push" && event.navigationType !== "replace") return;
    const key = browserKey();
    if (key !== undefined) arrivals.set(key, currentChoice());
  });
}
