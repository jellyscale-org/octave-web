import { useSyncExternalStore } from "react";
import { clearAfterMark, clearKeptAnswers } from "./keptAnswers.ts";

// A title's own facts changed at the server: its name, pictures and places in the lists may all be new. Nothing kept
// from before shows again, and every screen that shows titles asks once more, keeping what it shows until then.

// Every fact, or only whether it is watched and how far.
export type TitleChange = "facts" | "watching";

let changes = 0;
const listeners = new Set<(change: TitleChange) => void>();

function tell(change: TitleChange): void {
  changes += 1;
  listeners.forEach((listener) => listener(change));
}

export function noteTitleChange(): void {
  clearKeptAnswers();
  tell("facts");
}

// A list of titles not watched yet stays as it is through a mark, so a title just finished keeps its place.
export function noteWatchChange(): void {
  clearAfterMark();
  tell("watching");
}

export function onTitleChange(listener: (change: TitleChange) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// How many changes there have been: a new number asks again.
export function useTitleChanges(): number {
  return useSyncExternalStore(onTitleChange, () => changes);
}
