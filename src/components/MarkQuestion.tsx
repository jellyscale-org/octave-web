import { useEffect, useRef, useState } from "react";
import { useViewer } from "../data/viewer.tsx";
import { changeWatching, refusedWords, type WatchAction } from "../data/watchActions.ts";
import type { Question, WatchRow } from "../data/watched.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

export function actionFor(row: WatchRow): WatchAction {
  return row.watched ? "unmark" : "mark";
}

export function doneMessage(row: WatchRow): string {
  return row.watched ? words["toast.markedNotWatched"]() : words["toast.markedWatched"]();
}

interface MarkQuestionProps {
  row: WatchRow;
  question: Question;
  onClose: () => void;
}

// What a season or a whole show asks before it is marked: Cancel first and focused. A failure is said here, where the
// viewer still is, and nothing changes.
export function MarkQuestion({ row, question, onClose }: MarkQuestionProps) {
  const viewer = useViewer();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const shown = useRef(true);
  const [waiting, setWaiting] = useState(false);
  const [failures, setFailures] = useState(0);
  const described = Boolean(question.body) || failures > 0;

  useEffect(() => {
    shown.current = true;
    dialog.current?.showModal();
    cancelButton.current?.focus();
    return () => {
      shown.current = false;
    };
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  async function confirm() {
    setWaiting(true);
    const outcome = await changeWatching(actionFor(row), row.id);
    // One already on its way for this title: the button answers presses again.
    if (outcome === "stale") return setWaiting(false);
    // Canceling leaves the request to land; what it came to is then said as a message.
    if (!shown.current) return viewer.notify(outcome === "done" ? doneMessage(row) : refusedWords(actionFor(row)));
    setWaiting(false);
    if (outcome === "failed") return setFailures((count) => count + 1);
    viewer.notify(doneMessage(row));
    close();
  }

  return (
    <dialog
      ref={dialog}
      className="sheet confirm"
      aria-labelledby="watch-question"
      aria-describedby={described ? "watch-question-body" : undefined}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2 className="sheet__title" id="watch-question">{question.title}</h2>
      <div className="confirm__body" id="watch-question-body">
        {question.body && <p>{question.body}</p>}
        {failures > 0 && <p className="confirm__problem" role="alert" key={failures}><Icon name="alert" /><span>{refusedWords(actionFor(row))}</span></p>}
      </div>
      <div className="sheet__actions">
        <button className="button button--secondary" type="button" ref={cancelButton} onClick={close}>
          {words["action.cancel"]()}
        </button>
        <button
          className="button button--primary"
          type="button"
          aria-disabled={waiting || undefined}
          onClick={() => {
            if (!waiting) void confirm();
          }}
        >
          {question.action}
        </button>
      </div>
    </dialog>
  );
}
