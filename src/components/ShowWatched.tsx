import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { ShowDetails } from "../contract/answers.ts";
import type { Episode, Season } from "../contract/models.ts";
import { useViewer } from "../data/viewer.tsx";
import { changeWatching, refusedWords, type WatchAction } from "../data/watchActions.ts";
import { showWatched, showWatchRows, watchQuestion, type Question, type WatchRow } from "../data/watched.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { useDismissOnOutsidePress } from "./menuDismiss.ts";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { pointAround, type MenuPoint } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";

interface ShowWatchedProps {
  details: ShowDetails;
  // The season showing, and the episode Play names.
  season: Season | undefined;
  playing: Episode | undefined;
}

function actionFor(row: WatchRow): WatchAction {
  return row.watched ? "unmark" : "mark";
}

function doneMessage(row: WatchRow): string {
  return row.watched ? words["toast.markedNotWatched"]() : words["toast.markedWatched"]();
}

// A show's check button, filled when every regular episode is watched. It opens a menu to mark the episode Play names,
// the season showing or the whole show; a season and the show ask first.
export function ShowWatched({ details, season, playing }: ShowWatchedProps) {
  const asSheet = useMenuSheet();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The row whose question is being asked.
  const [asking, setAsking] = useState<{ row: WatchRow; question: Question }>();
  const rows = showWatchRows(details.id, details.seasons, season, playing);
  const watched = showWatched(details.seasons);
  const name = watched ? words["title.watched"]() : words["action.markWatched"]();

  function focusButton() {
    button.current?.focus({ preventScroll: true });
  }

  function close() {
    closeSheet(menu.current);
    setOpen(false);
    focusButton();
  }

  function ask(row: WatchRow) {
    close();
    setAsking({ row, question: watchQuestion(row, details.seasons, details.continueEpisode) });
  }

  if (rows.length === 0) return null;
  return (
    <span className="watched-button">
      <button
        className="icon-button"
        type="button"
        ref={button}
        aria-label={name}
        title={name}
        aria-haspopup={asSheet ? "dialog" : "menu"}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <Icon name={watched ? "check-fill" : "check"} />
      </button>
      {open && <ShowWatchedMenu rows={rows} menu={menu} asSheet={asSheet} anchor={() => pointAround(button.current)} onAsk={ask} onClose={close} />}
      {asking && (
        <AskDialog
          {...asking}
          onClose={() => {
            setAsking(undefined);
            focusButton();
          }}
        />
      )}
    </span>
  );
}

interface ShowWatchedMenuProps {
  rows: readonly WatchRow[];
  menu: RefObject<HTMLDivElement | null>;
  asSheet: boolean;
  anchor: () => MenuPoint;
  onAsk: (row: WatchRow) => void;
  onClose: () => void;
}

// An episode is marked at once; a failure keeps the menu open and says so above its rows.
function ShowWatchedMenu({ rows, menu, asSheet, anchor, onAsk, onClose }: ShowWatchedMenuProps) {
  const viewer = useViewer();
  // Each failure is a new line, so the same words are heard again.
  const [failure, setFailure] = useState<{ message: string; attempt: number }>();
  const heading = words["action.markWatched"]();
  const rowClass = asSheet ? "sheet-row watched-row" : "menu__item watched-row";

  useLayoutEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role='menuitemcheckbox']")?.focus({ preventScroll: true });
  }, [asSheet]);

  useDismissOnOutsidePress(menu, asSheet, onClose);

  async function choose(row: WatchRow) {
    if (row.scope !== "episode") return onAsk(row);
    const outcome = await changeWatching(actionFor(row), row.id);
    if (outcome === "stale") return;
    const stillOpen = menu.current !== null;
    const refused = refusedWords(actionFor(row));
    if (outcome === "failed" && stillOpen) return setFailure((last) => ({ message: refused, attempt: (last?.attempt ?? 0) + 1 }));
    viewer.notify(outcome === "done" ? doneMessage(row) : refused);
    if (stillOpen) onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // In a sheet Tab goes round the sheet's own stops.
    if (asSheet && event.key === "Tab") return;
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitemcheckbox']") ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(items.length - 1);
    else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <MenuPanel menu={menu} asSheet={asSheet} name={heading} rowsApart anchor={anchor} onKeyDown={onKeyDown} onClose={onClose}>
      {!asSheet && <p className="watch-menu__heading" aria-hidden="true">{heading}</p>}
      {failure && <p className="menu__failure menu__alert" role="alert" key={failure.attempt}><Icon name="alert" />{failure.message}</p>}
      <div className="menu__body" role="menu" aria-label={heading}>
        <ul className="menu__list" role="none">
          {rows.map((row) => (
            <li key={row.scope} role="none">
              <button className={rowClass} type="button" role="menuitemcheckbox" aria-checked={row.watched} onClick={() => void choose(row)}>
                <span>{row.label}</span>
                {row.watched && <Icon name="check-fill" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </MenuPanel>
  );
}

interface AskDialogProps {
  row: WatchRow;
  question: Question;
  onClose: () => void;
}

// Cancel first and focused. A failure is said here, where the viewer still is, and nothing changes.
function AskDialog({ row, question, onClose }: AskDialogProps) {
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
