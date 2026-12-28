import { useEffect, useRef, useState } from "react";
import type { TitleMatch } from "../contract/models.ts";
import type { MatchTitle } from "../components/useMatchWindow.tsx";
import { noteTitleChange } from "../data/titleChanges.ts";
import { loadTitle } from "../data/titles.ts";
import { untrusted } from "../data/untrusted.ts";
import { useViewer } from "../data/viewer.tsx";
import { noteNotOperator } from "../signIn/session.ts";
import { words } from "../words.ts";
import { changeMatch, checkChange, type Choice, type Outcome } from "./titleMatch.ts";

export interface Attempt {
  // Which answer its message tells of: the same words come again as a new message.
  id: number;
  choice: Choice;
  // "unsure": nothing says yet whether it changed.
  stage: "changing" | "checking" | "failed" | "unsure";
  reason?: string;
}

export interface MatchChange {
  attempt: Attempt | undefined;
  // One is under way, and no other starts until it ends.
  busy: boolean;
  change: (matchVersion: string, choice: Choice) => void;
  check: () => void;
  forget: () => void;
}

interface Handlers {
  // It changed while the window was open, which has nothing more to do.
  onDone: () => void;
  // It changed, whether or not the window is still open.
  onChanged: (match: TitleMatch) => void;
  // The match as it stands, read since a change that didn't happen.
  onRead: (match: TitleMatch) => void;
  // A refusal that changes more than this attempt: true once the window has dealt with it.
  onRefused: (reason: string, choice: Choice) => boolean;
}

// What an outcome says of the title's page, whether or not the window is still open.
function noteOutcome(outcome: Outcome) {
  if (outcome.kind === "refused" && outcome.reason === "operator-required") noteNotOperator();
  const stale = outcome.kind !== "refused" || outcome.unsure || outcome.reason === "match-changed" || outcome.reason === "title-not-found";
  if (stale) noteTitleChange();
}

// A change of a title's match, which goes on after the window closes: the page updates either way, and a failure
// nobody saw in the window is told in a notice.
export function useMatchChange(title: MatchTitle, { onDone, onChanged, onRead, onRefused }: Handlers): MatchChange {
  const viewer = useViewer();
  const [attempt, setAttempt] = useState<Attempt>();
  const running = useRef(false);
  const open = useRef(true);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  function tellOutside(outcome: Outcome) {
    if (outcome.kind === "changed") return onChanged(outcome.match);
    // Signed out, the app itself says so.
    if (outcome.kind === "refused" && outcome.reason === "not-signed-in") return;
    const about = { kind: title.kind, name: untrusted(title.name) ?? "" };
    const unsure = outcome.kind === "unknown" || (outcome.kind === "refused" && outcome.unsure);
    viewer.notify(unsure ? words["match.toastUnknown"](about) : words["match.toastNotChanged"](about));
  }

  function settle(outcome: Outcome, { id, choice }: Attempt) {
    if (outcome.kind === "changed") {
      onDone();
      return onChanged(outcome.match);
    }
    if (outcome.kind === "unknown") return setAttempt({ id, choice, stage: "unsure" });
    if (outcome.kind === "unchanged") {
      onRead(outcome.match);
      return setAttempt({ id, choice, stage: "failed" });
    }
    if (onRefused(outcome.reason, choice)) return setAttempt(undefined);
    setAttempt({ id, choice, stage: "failed", reason: outcome.reason });
  }

  async function run(next: Attempt, ask: () => Promise<Outcome>) {
    if (running.current) return;
    running.current = true;
    setAttempt(next);
    const outcome = await ask();
    noteOutcome(outcome);
    // The page behind has its new name and pictures before the window goes.
    if (outcome.kind === "changed" && open.current) await loadTitle(title.id, viewer.historyOf);
    running.current = false;
    if (open.current) settle(outcome, { ...next, id: next.id + 1 });
    else tellOutside(outcome);
  }

  const id = attempt?.id ?? 0;
  return {
    attempt,
    busy: attempt?.stage === "changing" || attempt?.stage === "checking",
    change: (matchVersion, choice) => void run({ id, choice, stage: "changing" }, () => changeMatch(title.id, matchVersion, choice)),
    check: () => {
      if (attempt) void run({ ...attempt, stage: "checking" }, () => checkChange(title.id, attempt.choice));
    },
    forget: () => {
      if (!running.current) setAttempt(undefined);
    },
  };
}
