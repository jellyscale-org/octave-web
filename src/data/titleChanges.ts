import { useSyncExternalStore } from "react";
import { clearKeptAnswers } from "./keptAnswers.ts";

// A title's own facts changed at the server: its name, pictures and places in the lists may all be new. Nothing kept
// from before shows again, and every screen that shows titles asks once more, keeping what it shows until then.

let changes = 0;
const listeners = new Set<() => void>();

export function noteTitleChange(): void {
  clearKeptAnswers();
  changes += 1;
  listeners.forEach((listener) => listener());
}

export function onTitleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// How many changes there have been: a new number asks again.
export function useTitleChanges(): number {
  return useSyncExternalStore(onTitleChange, () => changes);
}
