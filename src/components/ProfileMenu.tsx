import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./Icons.tsx";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { followAnchor, markEdges, placeMenu, pointAround, showRow, type MenuPoint } from "./menuPlacement.ts";

export interface ProfileMenuItem {
  id: string;
  label: string;
  // Set apart from the items above by a rule and space.
  separated?: boolean;
  // Words at the row's end, such as how many profiles there are; part of its accessible name.
  aside?: string;
  // Drawn before the label: a profile's disc, or `plus`.
  lead?: ReactNode;
  // A choice among the rows: the one in use is checked.
  checked?: boolean;
  onSelect: () => void;
}

interface ProfileMenuProps {
  name: string;
  className?: string;
  // What the menu is about, above its rows: the profile in use, or what the rows choose.
  head?: ReactNode;
  items: readonly ProfileMenuItem[];
  // The row focused on opening; the first when it isn't given.
  focusId?: string;
  point: MenuPoint;
  // The button it opened from, which it follows as the page scrolls or the window resizes.
  opener?: HTMLElement | null;
  onClose: () => void;
  // Escape, where it goes back a step rather than closing.
  onEscape?: () => void;
}

const pressEnds = ["mouseup", "click", "auxclick", "contextmenu"];
const presses = ["pointerdown", "mousedown", ...pressEnds];
const rows = "[role='menuitem'], [role='menuitemradio']";

function MenuRow({ item }: { item: ProfileMenuItem }) {
  const radio = item.checked !== undefined;
  return (
    <button
      className="menu__item menu__item--profile"
      role={radio ? "menuitemradio" : "menuitem"}
      aria-checked={radio ? item.checked : undefined}
      aria-label={item.aside ? `${item.label}, ${item.aside}` : undefined}
      type="button"
      data-menu-row={item.id}
      onClick={item.onSelect}
    >
      {item.lead}
      <span className="menu__label"><bdi>{item.label}</bdi></span>
      {item.aside && <span className="menu__aside" aria-hidden="true">{item.aside}</span>}
      {item.checked && <Icon name="chosen" />}
    </button>
  );
}

// The account menu. It opens on its first item or the one asked for, and nothing that opened it chooses anything.
export function ProfileMenu({ name, className, head, items, focusId, point, opener, onClose, onEscape }: ProfileMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  // Which rows there are: another profile listed while the menu is open changes them in place.
  const rowIds = items.map((item) => item.id).join("\n");

  // Opened from a button, it reads the button afresh, even on its first frame: the account menu can mount long after
  // it was opened, when the window widens past its sheet.
  const anchor = useCallback(() => (opener ? pointAround(opener, point.alignRight) : point), [point, opener]);

  // Placed again when its content changes, which changes its height.
  useLayoutEffect(() => {
    if (menu.current) placeMenu(menu.current, anchor());
  }, [anchor, name, rowIds]);

  // Its content changes in place, Switch profile's rows for the account's, so focus follows each change.
  useLayoutEffect(() => {
    if (!menu.current) return;
    const asked = focusId === undefined ? null : menu.current.querySelector<HTMLElement>(`[data-menu-row="${CSS.escape(focusId)}"]`);
    const row = asked ?? menu.current.querySelector<HTMLElement>(rows);
    row?.focus({ preventScroll: true });
    showRow(menu.current, row, true);
  }, [focusId, name]);

  // A row that goes while focused, as Add a profile does when a second profile appears, hands focus to the first row,
  // so the keys still reach the menu.
  useLayoutEffect(() => {
    if (!menu.current || menu.current.contains(document.activeElement)) return;
    const first = menu.current.querySelector<HTMLElement>(rows);
    first?.focus({ preventScroll: true });
    showRow(menu.current, first, true);
  }, [rowIds]);

  useEffect(() => {
    if (menu.current) return followAnchor(menu.current, anchor);
  }, [anchor]);

  useEffect(() => {
    function guard(event: Event) {
      const node = event.target;
      if (node instanceof Node && menu.current?.contains(node)) return;
      // A press outside only closes the menu: nothing beneath is pressed, followed or opened.
      swallow(event);
      if (event.type !== "click") swallowRestOfPress();
      onClose();
    }
    for (const type of presses) document.addEventListener(type, guard, true);
    return () => {
      for (const type of presses) document.removeEventListener(type, guard, true);
    };
  }, [onClose]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const focusable = Array.from(menu.current?.querySelectorAll<HTMLElement>(rows) ?? []);
    const index = focusable.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => {
      event.preventDefault();
      const row = focusable[(next + focusable.length) % focusable.length];
      row?.focus({ preventScroll: true });
      if (menu.current) showRow(menu.current, row ?? null);
    };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(focusable.length - 1);
    else if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      onEscape();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div
      className={className ? `menu menu--profile ${className}` : "menu menu--profile"}
      role="menu"
      aria-label={name}
      ref={menu}
      popover="manual"
      onKeyDown={onKeyDown}
      onScrollCapture={(event) => markEdges(event.currentTarget)}
    >
      {head}
      <ul className="menu__list" role="none">
        {items.map((item) => (
          <li key={item.id} role="none" className={item.separated ? "menu__separated" : undefined}>
            <MenuRow item={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}
