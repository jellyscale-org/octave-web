import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { words } from "../words.ts";
import { MenuChoice, type Choice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { useDismissOnOutsidePress } from "./menuDismiss.ts";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { endInsideRow, pointAround, showRow, type MenuPoint } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";
import { useMatchWindow, type MatchTitle } from "./useMatchWindow.tsx";
import { useSession } from "../signIn/session.ts";

function versionInUse(versions: readonly Choice[]): Choice | undefined {
  return versions.find((choice) => choice.selected) ?? versions[0];
}

interface TitleMoreProps {
  // The title this is for; its name is the menu's.
  title: MatchTitle;
  versions: readonly Choice[];
  onPick: (id: string) => void;
  // Opened to choose another version: More starts open at its versions, with focus on this one.
  openAt?: string;
}

// A title's More: Version, where there is another to choose, which applies at once; and for an operator the window that
// corrects what the title is matched to. With neither it draws nothing. The page always holds it, and an open window
// keeps its place, so the window outlives a change of what More offers.
export function TitleMore({ title, versions, onPick, openAt }: TitleMoreProps) {
  const { isOperator } = useSession();
  const asSheet = useMenuSheet();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The version focus starts on, for the first opening alone.
  const [focusId, setFocusId] = useState(openAt);
  const matchWindow = useMatchWindow(title, button);
  const offered = isOperator || versions.length > 1;

  useLayoutEffect(() => {
    if (openAt !== undefined) setOpen(true);
  }, [openAt]);

  function close() {
    closeSheet(menu.current);
    setOpen(false);
    setFocusId(undefined);
    button.current?.focus({ preventScroll: true });
  }

  function pick(id: string) {
    onPick(id);
    close();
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
        <MoreMenu
          title={title}
          versions={versions}
          focusId={focusId}
          menu={menu}
          asSheet={asSheet}
          anchor={() => pointAround(button.current)}
          onPick={pick}
          onCorrect={isOperator ? correct : undefined}
          onClose={close}
          onBack={() => setFocusId(undefined)}
        />
      )}
      {isOperator && <span className="visually-hidden" role="status">{matchWindow.said}</span>}
      {matchWindow.drawn}
    </div>
  );
}

interface MoreMenuProps {
  title: MatchTitle;
  versions: readonly Choice[];
  // Opens at the versions, with focus on this one.
  focusId?: string;
  menu: RefObject<HTMLDivElement | null>;
  asSheet: boolean;
  anchor: () => MenuPoint;
  onPick: (id: string) => void;
  // Opens the window that corrects the title's match; only an operator has it.
  onCorrect?: () => void;
  onClose: () => void;
  onBack: () => void;
}

// The rows, then the versions that Version opens, in the same panel. Escape goes back to the rows before it closes.
function MoreMenu({ title, versions, focusId, menu, asSheet, anchor, onPick, onCorrect, onClose, onBack }: MoreMenuProps) {
  const [listing, setListing] = useState(focusId !== undefined);
  const inUse = versionInUse(versions);
  const rowClass = asSheet ? "sheet-row" : "menu__item menu__item--more";
  const focusAt = versions.findIndex((choice) => choice.id === focusId);

  useLayoutEffect(() => {
    if (!menu.current) return;
    const asked = menu.current.querySelectorAll<HTMLElement>("[role='menuitemradio']")[focusAt];
    const chosen = listing ? (asked ?? menu.current.querySelector<HTMLElement>("[aria-checked='true']") ?? menu.current.querySelector<HTMLElement>("[role='menuitemradio']")) : menu.current.querySelector<HTMLElement>("[role='menuitem']");
    chosen?.focus({ preventScroll: true });
    // Cut first, so that a row the cut would hide counts as out of view.
    endInsideRow(menu.current);
    showRow(menu.current, chosen, true);
    endInsideRow(menu.current);
  }, [listing, focusAt, asSheet]);

  // More takes focus back.
  useDismissOnOutsidePress(menu, asSheet, onClose);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // In a sheet Tab goes round the sheet's own stops.
    if (asSheet && event.key === "Tab") return;
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (position: number) => {
      event.preventDefault();
      const item = items[(position + items.length) % items.length];
      item?.focus({ preventScroll: true });
      if (menu.current) showRow(menu.current, item ?? null);
    };
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(items.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      if (!listing) {
        onClose();
        return;
      }
      // Back at the row, Version opens afresh: the version offered was for the first opening alone.
      setListing(false);
      onBack();
    } else if (event.key === "Tab") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <MenuPanel menu={menu} asSheet={asSheet} name={title.name} anchor={anchor} onKeyDown={onKeyDown} onClose={onClose}>
      <ul className="menu__list" role="none">
        {listing ? (
          versions.map((choice) => <MenuChoice key={choice.id} choice={choice} asSheet={asSheet} onChoose={onPick} />)
        ) : (
          <>
            {versions.length > 1 && (
              <li role="none">
                <button className={rowClass} type="button" role="menuitem" onClick={() => setListing(true)}>
                  <span>{words["heading.version"]()}</span>{" "}
                  <span className="menu__help">{inUse?.label ?? ""}</span>
                  <Icon name="caret-right" />
                </button>
              </li>
            )}
            {onCorrect && (
              <li role="none">
                <button className={asSheet ? "sheet-row" : "menu__item"} type="button" role="menuitem" onClick={onCorrect}>
                  {words["match.choose"]({ kind: title.kind })}
                </button>
              </li>
            )}
          </>
        )}
      </ul>
    </MenuPanel>
  );
}
