import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Question, WatchRow } from "../data/watched.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { MarkQuestion } from "./MarkQuestion.tsx";
import { closeSheet } from "./MenuPanel.tsx";
import { pointAround } from "./menuPlacement.ts";
import type { TitleList } from "./titleLists.ts";
import { TitleMoreMenu, type StartOver } from "./TitleMoreMenu.tsx";
import { useMenuSheet } from "./useMedia.ts";
import { useMatchWindow, type MatchTitle } from "./useMatchWindow.tsx";
import { useSession } from "../signIn/session.ts";

interface TitleMoreProps {
  // The title this is for; its name is the menu's.
  title: MatchTitle;
  // Only where the page's main button is Resume.
  startOver?: StartOver;
  // What it can be marked by: the film, or a show's episode, season and whole.
  marks: readonly WatchRow[];
  // What a season or a whole show asks before it is marked.
  questionFor?: (row: WatchRow) => Question;
  // Audio, Subtitles and Version, those that apply.
  lists: readonly TitleList[];
  // The tracks didn't come: what is said, and the way forward.
  problem?: ReactNode;
  // Opened to choose another version: More starts open at its versions, with focus on this one.
  openAt?: string;
}

// A title's More: everything about it but Play. Its rows mark it as watched, choose its audio, subtitles and version, and
// for an operator open the window that corrects what the title is matched to. With no row it draws nothing. The page
// always holds it, and an open window keeps its place, so the window outlives a change of what More offers.
export function TitleMore({ title, startOver, marks, questionFor, lists, problem, openAt }: TitleMoreProps) {
  const { isOperator } = useSession();
  const asSheet = useMenuSheet();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The version focus starts on, for the first opening alone.
  const [focusId, setFocusId] = useState(openAt);
  // The row whose question is being asked.
  const [asking, setAsking] = useState<{ row: WatchRow; question: Question }>();
  // A mark that was refused, said in the menu open when the answer comes, which may not be the one that asked. Each is
  // a new line, so the same words are heard again.
  const [failure, setFailure] = useState<{ message: string; attempt: number }>();
  const matchWindow = useMatchWindow(title, button);
  const offered = isOperator || Boolean(startOver) || marks.length > 0 || lists.length > 0 || Boolean(problem);

  useLayoutEffect(() => {
    if (openAt !== undefined) setOpen(true);
  }, [openAt]);

  function focusButton() {
    button.current?.focus({ preventScroll: true });
  }

  function close() {
    closeSheet(menu.current);
    setOpen(false);
    setFocusId(undefined);
    setFailure(undefined);
    focusButton();
  }

  function ask(row: WatchRow, question: Question) {
    close();
    setAsking({ row, question });
  }

  function correct() {
    close();
    matchWindow.open();
  }

  if (!offered && !matchWindow.drawn) return null;
  return (
    <div className="title-more">
      {offered && (
        <button
          className="icon-button"
          type="button"
          ref={button}
          aria-label={words["action.more"]()}
          title={words["action.more"]()}
          aria-haspopup={asSheet ? "dialog" : "menu"}
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            setOpen(true);
          }}
        >
          <Icon name="more" />
        </button>
      )}
      {offered && open && (
        <TitleMoreMenu
          title={title}
          startOver={startOver}
          marks={marks}
          questionFor={questionFor}
          lists={lists}
          problem={problem}
          failure={failure}
          focusId={focusId}
          menu={menu}
          asSheet={asSheet}
          anchor={() => pointAround(button.current)}
          onAsk={ask}
          onFailure={(message) => setFailure((last) => ({ message, attempt: (last?.attempt ?? 0) + 1 }))}
          onCorrect={isOperator ? correct : undefined}
          onClose={close}
          onList={() => setFailure(undefined)}
          onBack={() => setFocusId(undefined)}
        />
      )}
      {asking && (
        <MarkQuestion
          {...asking}
          onClose={() => {
            setAsking(undefined);
            focusButton();
          }}
        />
      )}
      {isOperator && <span className="visually-hidden" role="status">{matchWindow.said}</span>}
      {matchWindow.drawn}
    </div>
  );
}
