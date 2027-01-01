import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useViewer } from "../data/viewer.tsx";
import { changeWatching, refusedWords } from "../data/watchActions.ts";
import type { Question, WatchRow } from "../data/watched.ts";
import { words } from "../words.ts";
import { MenuChoice, type Choice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { actionFor, doneMessage } from "./MarkQuestion.tsx";
import { useDismissOnOutsidePress } from "./menuDismiss.ts";
import { MenuPanel } from "./MenuPanel.tsx";
import { endInsideRow, showRow, type MenuPoint } from "./menuPlacement.ts";
import type { TitleList } from "./titleLists.ts";
import type { MatchTitle } from "./useMatchWindow.tsx";
import { usePictureLimit } from "./usePictureLimit.ts";

// Resume turning into Play would narrow and lower it, moving More from under the pointer: Play keeps its size while the
// page stays. Answers how to let it go, where nothing came of the press.
function holdPlaySize(menu: Element | null) {
  const play = menu?.closest(".title-card__actions")?.querySelector<HTMLElement>(".play-button");
  if (!play) return () => undefined;
  const { minInlineSize, minBlockSize } = play.style;
  const { width, height } = play.getBoundingClientRect();
  // Written back just as measured, Firefox can hold a size a sixtieth of a pixel short, and More moves with it.
  play.style.minInlineSize = `min(${width + 0.001}px, 100%)`;
  play.style.minBlockSize = `${height + 0.001}px`;
  return () => Object.assign(play.style, { minInlineSize, minBlockSize });
}

// What the arrows go over: the rows, and the way forward under a problem.
function stopsIn(menu: HTMLElement | null): HTMLElement[] {
  return Array.from(menu?.querySelectorAll<HTMLElement>("button, a") ?? []);
}

// Where focus starts in an open list: the version asked for, else the choice in use, else the first.
function startingChoice(menu: HTMLElement, choices: readonly Choice[], focusId: string | undefined): HTMLElement | undefined {
  const rows = Array.from(menu.querySelectorAll<HTMLElement>("[role='menuitemradio']"));
  const asked = rows[choices.findIndex((choice) => choice.id === focusId)];
  return asked ?? rows.find((row) => row.getAttribute("aria-checked") === "true") ?? rows[0];
}

// Where focus starts among the rows: the one whose list was just left, else the first.
function startingRow(menu: HTMLElement, left: string | undefined): HTMLElement | null {
  return menu.querySelector<HTMLElement>(`[data-list="${left}"]`) ?? stopsIn(menu)[0] ?? null;
}

// The second press of a double one lands on whatever the first one brought there: it does nothing.
function ignoreSecondPress(event: MouseEvent) {
  if (event.detail < 2) return;
  event.preventDefault();
  event.stopPropagation();
}

export interface StartOver {
  label: string;
  onPress: () => void;
}

interface TitleMoreMenuProps {
  title: MatchTitle;
  startOver?: StartOver;
  marks: readonly WatchRow[];
  questionFor?: (row: WatchRow) => Question;
  lists: readonly TitleList[];
  // Stands in the place of Audio and Subtitles.
  problem?: ReactNode;
  failure?: { message: string; attempt: number };
  // Opens at the versions, with focus on this one.
  focusId?: string;
  menu: RefObject<HTMLDivElement | null>;
  asSheet: boolean;
  anchor: () => MenuPoint;
  onAsk: (row: WatchRow, question: Question) => void;
  onFailure: (message: string) => void;
  // Opens the window that corrects the title's match; only an operator has it.
  onCorrect?: () => void;
  onClose: () => void;
  onList: () => void;
  onBack: () => void;
}

// More's rows, or the list one of them opened, in the same panel. Back and Escape go to the rows before Escape closes.
export function TitleMoreMenu({ title, startOver, marks, questionFor, lists, problem, failure, focusId, menu, asSheet, anchor, onAsk, onFailure, onCorrect, onClose, onList, onBack }: TitleMoreMenuProps) {
  const viewer = useViewer();
  const limit = usePictureLimit();
  const noteId = useId();
  const [listing, setListing] = useState<TitleList["key"] | undefined>(focusId === undefined ? undefined : "version");
  // The list last opened, whose row takes focus back.
  const left = useRef(listing);
  // The place of the stop last in focus: it takes focus again when the window's width gives the menu its other shape.
  const lastFocused = useRef(-1);
  // Whether this opening still shows its rows, for an answer that comes late.
  const showsRows = useRef(false);
  const limits: TitleList = {
    key: "limit",
    label: words["limit.name"](),
    note: words["limit.keptForAll"](),
    value: limit.current,
    choices: limit.choices,
    onPick: limit.pick,
  };
  const list = [...lists, limits].find((item) => item.key === listing && item.choices.length > 0);
  const listed = list?.key;
  // The rows and the limits may pass the usual height; a long list of tracks may not. Read as the menu follows More.
  const tall = useRef(true);
  tall.current = !list || listed === "limit";
  const name = list?.label ?? title.name;
  const rowClass = asSheet ? "sheet-row" : "menu__item";
  // A menu may hold only its rows: with the problem among them, they are a group of buttons.
  const grouped = !list && Boolean(problem);
  const rowRole = grouped ? undefined : "menuitem";

  useLayoutEffect(() => {
    if (!menu.current) return;
    const start = stopsIn(menu.current)[lastFocused.current] ?? (list ? startingChoice(menu.current, list.choices, focusId) : startingRow(menu.current, left.current));
    start?.focus({ preventScroll: true });
    // Cut first, so that a row the cut would hide counts as out of view.
    endInsideRow(menu.current);
    showRow(menu.current, start ?? null, true);
    endInsideRow(menu.current);
  }, [listed, focusId, asSheet]);

  useLayoutEffect(() => {
    showsRows.current = listed === undefined;
    return () => {
      showsRows.current = false;
    };
  }, [listed]);

  // An answer can take away the row or the button in focus. Focus stays in the menu: on the problem's way forward, else
  // on what stands in that place now.
  useLayoutEffect(() => {
    if (!menu.current || document.activeElement !== document.body) return;
    const stops = stopsIn(menu.current);
    const forward = menu.current.querySelector<HTMLElement>(".browse__state :is(button, a)");
    const next = forward ?? stops[Math.min(lastFocused.current, stops.length - 1)];
    next?.focus({ preventScroll: true });
    showRow(menu.current, next ?? null);
  });

  // More takes focus back.
  useDismissOnOutsidePress(menu, asSheet, onClose);

  function openList(key: TitleList["key"]) {
    left.current = key;
    lastFocused.current = -1;
    onList();
    setListing(key);
  }

  function back() {
    lastFocused.current = -1;
    setListing(undefined);
    // Back at the row, Version opens afresh: the version offered was for the first opening alone.
    onBack();
  }

  function pick(id: string) {
    if (list?.onPick(id) === false) {
      return onFailure(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
    }
    onClose();
  }

  // A season and a whole show ask first. A film or an episode is marked at once: done closes the rows it was asked from,
  // and a failure is said above whatever the menu shows, or as a message once it is closed.
  async function mark(row: WatchRow) {
    if (questionFor && row.scope !== "episode") return onAsk(row, questionFor(row));
    const letPlayGo = holdPlaySize(menu.current);
    const outcome = await changeWatching(actionFor(row), row.id);
    if (outcome !== "done") letPlayGo();
    if (outcome === "stale") return;
    const refused = refusedWords(actionFor(row));
    if (outcome === "failed" && menu.current !== null) return onFailure(refused);
    viewer.notify(outcome === "done" ? doneMessage(row) : refused);
    if (showsRows.current) onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // In a sheet Tab goes round the sheet's own stops.
    if (asSheet && event.key === "Tab") return;
    // Enter held down is one press, or it would open More again and undo what it did.
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
      return;
    }
    const stops = stopsIn(menu.current);
    const index = stops.indexOf(document.activeElement as HTMLElement);
    const focusAt = (position: number) => {
      event.preventDefault();
      const stop = stops[(position + stops.length) % stops.length];
      stop?.focus({ preventScroll: true });
      if (menu.current) showRow(menu.current, stop ?? null);
    };
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(stops.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      if (list) back();
      else onClose();
    } else if (event.key === "Tab") {
      event.preventDefault();
      onClose();
    }
  }

  const choiceRow = (choice: Choice) => <MenuChoice key={choice.id} choice={choice} asSheet={asSheet} onChoose={pick} />;
  return (
    <MenuPanel
      menu={menu}
      asSheet={asSheet}
      name={name}
      heading={list?.note ? title.name : name}
      rowsApart
      anchor={() => ({ ...anchor(), tall: tall.current })}
      onKeyDown={onKeyDown}
      onFocus={(event) => { lastFocused.current = stopsIn(menu.current).indexOf(event.target); }}
      onClose={onClose}
    >
      {failure && <p className="menu__failure menu__alert" role="alert" key={failure.attempt}><Icon name="alert" />{failure.message}</p>}
      <div className="menu__body" role={grouped ? "group" : "menu"} aria-label={name} aria-describedby={list?.note ? noteId : undefined} onClickCapture={ignoreSecondPress}>
        {list && (
          <ul className="menu__list menu__list--pinned" role="none">
            <li role="none">
              <button
                className={`${rowClass} menu__back`}
                type="button"
                role="menuitem"
                aria-label={list.note && `${list.label}, ${words["action.back"]()}`}
                onClick={back}
              >
                <Icon name="caret-left" />
                <span>{list.note ? list.label : words["action.back"]()}</span>
              </button>
            </li>
            {list.note && <li className="menu__foot" id={noteId} aria-hidden="true">{list.note}</li>}
            {list.choices.filter((choice) => choice.pinned).map(choiceRow)}
          </ul>
        )}
        <ul className="menu__list" role="none">
          {list ? (
            list.choices.filter((choice) => !choice.pinned).map(choiceRow)
          ) : (
            <>
              {startOver && (
                <li role="none">
                  <button className={rowClass} type="button" role={rowRole} onClick={startOver.onPress}>{startOver.label}</button>
                </li>
              )}
              {marks.map((row) => (
                <li key={row.scope} role="none">
                  <button className={rowClass} type="button" role={rowRole} onClick={() => void mark(row)}>{row.label}</button>
                </li>
              ))}
              {problem && <li role="none">{problem}</li>}
              {lists.map((item) => <ListRow key={item.key} list={item} rowClass={rowClass} role={rowRole} onOpen={openList} />)}
              {onCorrect && (
                <li role="none">
                  <button className={rowClass} type="button" role={rowRole} onClick={onCorrect}>{words["match.choose"]({ kind: title.kind })}</button>
                </li>
              )}
              <ListRow list={limits} rowClass={rowClass} role={rowRole} onOpen={openList} />
            </>
          )}
        </ul>
      </div>
    </MenuPanel>
  );
}

// The row that opens a list, with what is in use at its end. With nothing to choose it can still be reached and read.
function ListRow({ list, rowClass, role, onOpen }: { list: TitleList; rowClass: string; role?: "menuitem"; onOpen: (key: TitleList["key"]) => void }) {
  const opens = list.choices.length > 0;
  const waiting = list.value === undefined;
  const forAll = list.key === "limit";
  return (
    <li className={forAll ? "menu__for-all" : undefined} role="none">
      {forAll && <p className="menu__foot" aria-hidden="true">{words["limit.everything"]()}</p>}
      <button
        className={`${rowClass} menu__opens`}
        type="button"
        role={role}
        aria-label={forAll ? words["limit.rowName"]({ value: list.value ?? "" }) : undefined}
        aria-haspopup={opens ? "menu" : undefined}
        data-list={list.key}
        aria-disabled={!opens || undefined}
        onClick={() => {
          if (opens) onOpen(list.key);
        }}
      >
        <span>{list.label}</span>{" "}
        {!waiting && <span className="menu__help">{list.value}</span>}
        {(opens || waiting) && <Icon name="caret-right" />}
      </button>
    </li>
  );
}
