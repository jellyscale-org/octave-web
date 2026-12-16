import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { followAnchor, markEdges, placeMenu, pointAround, type MenuPoint } from "./menuPlacement.ts";

export interface ProfileMenuItem {
  id: string;
  label: string;
  help?: string;
  // Set apart from the items above by a rule and space.
  separated?: boolean;
  onSelect: () => void;
}

interface ProfileMenuProps {
  name: string;
  className?: string;
  heading?: string;
  detail?: string;
  items: readonly ProfileMenuItem[];
  point: MenuPoint;
  // Opened by a mouse button or a held finger: the rest of that press belongs to the opening.
  byPointer: boolean;
  // The button it opened from, which it follows as the page scrolls or the window resizes.
  opener?: HTMLElement | null;
  onClose: () => void;
}

const pressEnds = ["mouseup", "click", "auxclick", "contextmenu"];
const presses = ["pointerdown", "mousedown", ...pressEnds];

// A name's menu and the account menu. It opens on its first item, and nothing that opened it chooses anything.
export function ProfileMenu({ name, className, heading, detail, items, point, byPointer, opener, onClose }: ProfileMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const opening = useRef(byPointer);

  // Opened at the pointer, it stays at that point, kept inside the window. Opened from a button, it reads the button
  // afresh, even on its first frame: the account menu can mount long after it was opened, when the window widens
  // past its sheet.
  const anchor = useCallback(
    () => (byPointer || !opener ? point : pointAround(opener, point.alignRight)),
    [point, byPointer, opener],
  );

  useLayoutEffect(() => {
    if (menu.current) placeMenu(menu.current, anchor());
    menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    if (menu.current) return followAnchor(menu.current, anchor);
  }, [anchor]);

  useEffect(() => {
    function guard(event: Event) {
      if (event.type === "pointerdown") opening.current = false;
      // The release of the opening press, wherever it lands; a key's or an assistive technology's click is never one.
      const keyClick = event instanceof MouseEvent && event.type === "click" && event.detail === 0;
      if (opening.current && pressEnds.includes(event.type) && !keyClick) {
        swallow(event);
        return;
      }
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
    const focusable = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? []);
    const index = focusable.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => {
      event.preventDefault();
      focusable[(next + focusable.length) % focusable.length]?.focus();
    };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(focusable.length - 1);
    else if (event.key === "Escape" || event.key === "Tab") {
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
      {heading && <p className="menu__heading" aria-hidden="true"><bdi>{heading}</bdi></p>}
      {detail && <p className="menu__detail"><bdi>{detail}</bdi></p>}
      <ul className="menu__list" role="none">
        {items.map((item) => (
          <li key={item.id} role="none" className={item.separated ? "menu__separated" : undefined}>
            <button className="menu__item menu__item--profile" role="menuitem" type="button" onClick={item.onSelect}>
              <span className="menu__label">{item.label}</span>
              {item.help && <span className="menu__help">{item.help}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

