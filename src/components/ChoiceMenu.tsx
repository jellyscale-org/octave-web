import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { followAnchor, markEdges, placeMenu, pointAround, showRow, type MenuPoint } from "./menuPlacement.ts";

export interface Choice {
  id: string;
  label: string;
  // Said after the label in secondary text, such as a season's state.
  detail?: string;
  selected?: boolean;
  disabled?: boolean;
  // Stays at the top while the rest scroll under it, as Subtitles' Off does.
  pinned?: boolean;
}

// One heading and its choices, as the compact stage's single Subtitles and audio menu holds Audio, Subtitles and Version.
export interface ChoiceGroup {
  name: string;
  choices: readonly Choice[];
  onPick: (id: string) => void;
}

interface ChoiceMenuProps {
  name: string;
  button: ReactNode;
  choices?: readonly Choice[];
  onPick?: (id: string) => void;
  groups?: readonly ChoiceGroup[];
  className?: string;
  // Where the button's words alone don't say what it chooses.
  buttonName?: string;
  // A title page's choice rows close on Tab, unchanged, as the title menu does.
  closesOnTab?: boolean;
}

function MenuChoice({ choice, onChoose }: { choice: Choice; onChoose: (id: string) => void }) {
  const id = useId();
  return (
    <li role="none">
      <button
        className="menu__item menu__item--choice"
        type="button"
        role="menuitemradio"
        aria-checked={choice.selected ?? false}
        aria-disabled={choice.disabled ?? false}
        // A detail describes its row, so the row's name stays its label.
        aria-labelledby={choice.detail ? `${id}-name` : undefined}
        aria-describedby={choice.detail ? `${id}-detail` : undefined}
        onClick={() => {
          if (!choice.disabled) onChoose(choice.id);
        }}
      >
        <span id={`${id}-name`}>{choice.label}</span>
        {choice.detail && <span className="menu__detail" id={`${id}-detail`}>{choice.detail}</span>}
      </button>
    </li>
  );
}

// A button with a small menu: Sort and Jump to a letter use the same opening, focus and placement rules.
export function ChoiceMenu({ name, button, choices, onPick, groups, className, buttonName, closesOnTab = false }: ChoiceMenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<MenuPoint>({ x: 0, y: 0, flipY: 0 });

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    setPoint(pointAround(trigger.current));
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (open && menu.current) placeMenu(menu.current, point);
  }, [open, point]);

  useEffect(() => {
    if (open && menu.current) return followAnchor(menu.current, () => pointAround(trigger.current));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']:not([aria-disabled='true'])") ?? []);
    const first = items.find((item) => item.getAttribute("aria-checked") === "true") ?? items[0];
    first?.focus({ preventScroll: true });
    if (menu.current) showRow(menu.current, first ?? null, true);
    function guard(event: Event) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menu.current?.contains(target) || trigger.current?.contains(target)) return;
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    }
    for (const type of ["pointerdown", "click", "contextmenu"]) document.addEventListener(type, guard, true);
    return () => {
      for (const type of ["pointerdown", "click", "contextmenu"]) document.removeEventListener(type, guard, true);
    };
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // A row that can't be chosen is still reached, so it can be read.
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? []);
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
      close();
    } else if (event.key === "Tab") {
      // A menu keeps focus until it is closed; only the title menu and a title page's choices close on Tab.
      event.preventDefault();
      if (closesOnTab) close();
    }
  }

  function pick(id: string, choose: ((id: string) => void) | undefined) {
    setOpen(false);
    choose?.(id);
    trigger.current?.focus({ preventScroll: true });
  }

  const pinned = (choices ?? []).filter((choice) => choice.pinned);
  const scrolling = (choices ?? []).filter((choice) => !choice.pinned);

  return (
    <div className="choice-menu">
      <button
        className={className ?? "button button--quiet"}
        type="button"
        ref={trigger}
        aria-label={buttonName}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(event) => {
          if (open || event.key !== "ArrowDown") return;
          event.preventDefault();
          toggle();
        }}
      >
        {button}
      </button>
      {open && (
        <div
          className="menu"
          role="menu"
          aria-label={name}
          ref={menu}
          popover="manual"
          onKeyDown={onKeyDown}
          onScrollCapture={(event) => markEdges(event.currentTarget)}
        >
          {groups ? (
            groups.map((group) => (
              <div className="menu__group" role="group" aria-label={group.name} key={group.name}>
                <p className="menu__group-name">{group.name}</p>
                <ul className="menu__list" role="none">
                  {group.choices.map((choice) => (
                    <MenuChoice key={choice.id} choice={choice} onChoose={(id) => pick(id, group.onPick)} />
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <>
              {pinned.length > 0 && (
                <ul className="menu__list menu__list--pinned" role="none">
                  {pinned.map((choice) => (
                    <MenuChoice key={choice.id} choice={choice} onChoose={(id) => pick(id, onPick)} />
                  ))}
                </ul>
              )}
              <ul className="menu__list" role="none">
                {scrolling.map((choice) => (
                  <MenuChoice key={choice.id} choice={choice} onChoose={(id) => pick(id, onPick)} />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
