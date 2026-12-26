import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { words } from "../words.ts";
import { MenuChoice, type Choice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { endInsideRow, pointAround, showRow, type MenuPoint } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";

function versionInUse(versions: readonly Choice[]): Choice | undefined {
  return versions.find((choice) => choice.selected) ?? versions[0];
}

interface TitleMoreProps {
  // The title whose versions these are: the menu's name.
  name: string;
  versions: readonly Choice[];
  onPick: (id: string) => void;
  // Opened to choose another version: More starts open at its versions, with focus on this one.
  openAt?: string;
}

// A title's More: Version alone, and only where there is a version to choose. Choosing one applies at once.
export function TitleMore({ name, versions, onPick, openAt }: TitleMoreProps) {
  const asSheet = useMenuSheet();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The version focus starts on, for the first opening alone.
  const [focusId, setFocusId] = useState(openAt);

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

  return (
    <div className="title-more">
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
      {open && (
        <MoreMenu
          name={name}
          versions={versions}
          focusId={focusId}
          menu={menu}
          asSheet={asSheet}
          anchor={() => pointAround(button.current)}
          onPick={pick}
          onClose={close}
          onBack={() => setFocusId(undefined)}
        />
      )}
    </div>
  );
}

interface MoreMenuProps {
  name: string;
  versions: readonly Choice[];
  // Opens at the versions, with focus on this one.
  focusId?: string;
  menu: RefObject<HTMLDivElement | null>;
  asSheet: boolean;
  anchor: () => MenuPoint;
  onPick: (id: string) => void;
  onClose: () => void;
  onBack: () => void;
}

// The Version row, then the versions it opens, in the same panel. Escape goes back to the row before it closes.
function MoreMenu({ name, versions, focusId, menu, asSheet, anchor, onPick, onClose, onBack }: MoreMenuProps) {
  const [listing, setListing] = useState(focusId !== undefined);
  const inUse = versionInUse(versions);
  const focusAt = versions.findIndex((choice) => choice.id === focusId);

  useLayoutEffect(() => {
    if (!menu.current) return;
    const asked = menu.current.querySelectorAll<HTMLElement>("[role='menuitemradio']")[focusAt];
    const chosen = listing ? (asked ?? menu.current.querySelector<HTMLElement>("[aria-checked='true']") ?? menu.current.querySelector<HTMLElement>("[role='menuitemradio']")) : menu.current.querySelector<HTMLElement>("[role='menuitem']");
    chosen?.focus({ preventScroll: true });
    showRow(menu.current, chosen, true);
    endInsideRow(menu.current);
  }, [listing, focusAt, asSheet]);

  // A press outside only closes the menu: nothing beneath is pressed, followed or opened, and More takes focus back.
  useEffect(() => {
    // A sheet's shade takes them.
    if (asSheet) return;
    function guard(event: Event) {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (menu.current?.contains(node)) return;
      swallow(event);
      if (event.type !== "click") swallowRestOfPress();
      onClose();
    }
    const names = ["pointerdown", "mousedown", "mouseup", "click", "auxclick", "contextmenu"];
    for (const name of names) document.addEventListener(name, guard, true);
    return () => {
      for (const name of names) document.removeEventListener(name, guard, true);
    };
  }, [onClose, asSheet]);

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
    <MenuPanel menu={menu} asSheet={asSheet} name={name} anchor={anchor} onKeyDown={onKeyDown} onClose={onClose}>
      <ul className="menu__list" role="none">
        {listing ? (
          versions.map((choice) => <MenuChoice key={choice.id} choice={choice} asSheet={asSheet} onChoose={onPick} />)
        ) : (
          <li role="none">
            <button className={asSheet ? "sheet-row" : "menu__item menu__item--more"} type="button" role="menuitem" onClick={() => setListing(true)}>
              <span>{words["heading.version"]()}</span>{" "}
              <span className="menu__help">{inUse?.label ?? ""}</span>
              <Icon name="caret-right" />
            </button>
          </li>
        )}
      </ul>
    </MenuPanel>
  );
}
