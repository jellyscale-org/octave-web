import { useEffect, useRef, useState } from "react";
import type { SignOutOutcome, SignOutProblem } from "../signIn/signOutOutcome.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

type Phase = { kind: "confirm" } | { kind: "waiting" } | { kind: "failed"; problem: SignOutProblem };

interface SignOutConfirmProps {
  // On a browser that asks who's watching, anyone may be pressing: it says what stays and what signing in again needs.
  shared: boolean;
  attempt: (signal: AbortSignal) => Promise<SignOutOutcome>;
  onClose: () => void;
  // Shown open at a failed attempt, for a sign-out tried without a confirmation.
  initialProblem?: SignOutProblem;
}

export function signOutProblemSentence(problem: SignOutProblem): string {
  switch (problem) {
    case "no-answer":
      return words["account.signOutNoAnswer"]();
    case "busy":
      return words["account.signOutBusy"]({ serverName: window.location.host });
    case "offline":
      return words["account.signOutOffline"]();
    case "failed":
      return words["account.signOutFailed"]();
  }
}

// Signing out always asks first, with Cancel first and focused. While the request is out the dialog stays with
// Signing out… focused and Cancel able to stop it; on failure it keeps its heading, says one approved sentence and
// offers Try again over Cancel. Only a 204 or a 401 moves on, and the session does that.
export function SignOutConfirm({ shared, attempt, onClose, initialProblem }: SignOutConfirmProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>(initialProblem ? { kind: "failed", problem: initialProblem } : { kind: "confirm" });

  useEffect(() => {
    dialog.current?.showModal();
    if (initialProblem) retryButton.current?.focus();
    else cancelButton.current?.focus();
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    if (phase.kind === "failed") retryButton.current?.focus({ preventScroll: true });
    else if (phase.kind === "waiting") confirmButton.current?.focus({ preventScroll: true });
  }, [phase.kind]);

  function close() {
    dialog.current?.close();
    onClose();
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    close();
  }

  async function run() {
    if (phase.kind === "waiting") return;
    controller.current?.abort();
    const ask = new AbortController();
    controller.current = ask;
    setPhase({ kind: "waiting" });
    const outcome = await attempt(ask.signal);
    if (controller.current !== ask || ask.signal.aborted) return;
    controller.current = null;
    if (outcome.kind === "failed") {
      setPhase({ kind: "failed", problem: outcome.problem });
      return;
    }
    close();
  }

  const waiting = phase.kind === "waiting";
  const problem = phase.kind === "failed" ? signOutProblemSentence(phase.problem) : null;
  const describedBy = problem !== null || shared ? "sign-out-body" : undefined;

  return (
    <dialog
      ref={dialog}
      className="sheet confirm"
      aria-labelledby="sign-out-title"
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <h2 className="sheet__title" id="sign-out-title">{words["account.signOutTitleUnnamed"]()}</h2>
      {problem !== null && (
        <div className="confirm__body" id="sign-out-body">
          <p className="confirm__problem" role="alert">
            <Icon name="alert" />
            <span>{problem}</span>
          </p>
        </div>
      )}
      {problem === null && shared && (
        <div className="confirm__body" id="sign-out-body">
          <p>{words["who.signOutBodyThisAccount"]()}</p>
        </div>
      )}
      {phase.kind === "failed" ? (
        <div className="sheet__actions">
          <button className="button button--primary" type="button" ref={retryButton} onClick={() => void run()}>
            {words["action.tryAgain"]()}
          </button>
          <button className="button button--secondary" type="button" ref={cancelButton} onClick={cancel}>
            {words["action.cancel"]()}
          </button>
        </div>
      ) : (
        <div className="sheet__actions">
          <button className="button button--secondary" type="button" ref={cancelButton} onClick={cancel}>
            {words["action.cancel"]()}
          </button>
          <button
            className="button button--primary"
            type="button"
            ref={confirmButton}
            aria-disabled={waiting || undefined}
            onClick={() => {
              if (!waiting) void run();
            }}
          >
            {waiting ? words["state.signingOut"]() : words["action.signOut"]()}
          </button>
        </div>
      )}
    </dialog>
  );
}
