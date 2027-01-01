// Answers already shown, so Back and a return draw them at once while they are asked for again. They tell what the
// person browsed, so they live in this page's memory only, which belongs to one server, and all go whenever who is
// watching may have changed or a sign-in starts or ends. Each kind holds a fixed number at most, the least recently
// used going first.

import type { Action } from "../contract/models.ts";

// A problem asking again for what is shown leaves it in place, unless the server has decided, not only stumbled: then
// the kept answer goes and the problem shows. A list that failed to answer says nothing, and shows what it had.
export function leavesKept(problem: { status: "failed" } | { status: "refused"; action: Action }): boolean {
  return problem.status === "failed" || problem.action === "retry";
}

const clears = new Set<() => void>();
// The clears of what a mark may have changed.
const clearsAfterMark = new Set<() => void>();
// Changes at each clear, so an answer asked for before it is never kept after it.
let era = 0;

export interface KeptAnswers<Value> {
  kept(key: string): Value | undefined;
  // Kept only if nothing was cleared since `askedIn`.
  keep(key: string, value: Value, askedIn: number): void;
  forget(key: string): void;
  clear(): void;
}

export function answersEra(): number {
  return era;
}

// `throughMarks`: marking a title as watched leaves these answers, which its caller keeps right by itself.
export function keptAnswers<Value>(atMost: number, { throughMarks = false } = {}): KeptAnswers<Value> {
  const held = new Map<string, Value>();
  const clear = () => held.clear();
  clears.add(clear);
  if (!throughMarks) clearsAfterMark.add(clear);
  return {
    kept(key) {
      const value = held.get(key);
      if (value === undefined) return undefined;
      held.delete(key);
      held.set(key, value);
      return value;
    },
    keep(key, value, askedIn) {
      if (askedIn !== era) return;
      held.delete(key);
      held.set(key, value);
      for (const oldest of held.keys()) {
        if (held.size <= atMost) break;
        held.delete(oldest);
      }
    },
    forget(key) {
      held.delete(key);
    },
    clear,
  };
}

// For what isn't an answer but must go with them, such as titles waiting to be asked for.
export function onKeptAnswersClear(clear: () => void): void {
  clears.add(clear);
  clearsAfterMark.add(clear);
}

export function clearKeptAnswers(): void {
  era += 1;
  clears.forEach((clear) => clear());
}

// What a title was marked as changed: every answer that may tell it goes, but those kept through marks.
export function clearAfterMark(): void {
  era += 1;
  clearsAfterMark.forEach((clear) => clear());
}
