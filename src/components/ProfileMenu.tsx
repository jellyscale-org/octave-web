import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { followAnchor, markEdges, placeMenu, pointAround, type MenuPoint } from "./menuPlacement.ts";

export interface ProfileMenuItem {
  id: string;
  label: string;
  // Set apart from the items above by a rule and space.
  separated?: boolean;
  onSelect: () => void;
}

interface ProfileMenuProps {
  name: string;
  className?: string;
  detail?: string;
  items: readonly ProfileMenuItem[];
  point: MenuPoint;
  // The button it opened from, which it follows as the page scrolls or the window resizes.
  opener?: HTMLElement | null;
  onClose: () => void;
}

const pressEnds = ["mouseup", "click", "auxclick", "contextmenu"];
const presses = ["pointerdown", "mousedown", ...pressEnds];

// The account menu. It opens on its first item, and nothing that opened it chooses anything.
export function ProfileMenu({ name, className, detail, items, point, opener, onClose }: ProfileMenuProps) {
  const menu = useRef<HTMLDivElement>(null);

  // Opened from a button, it reads the button afresh, even on its first frame: the account menu can mount long after
  // it was opened, when the window widens past its sheet.
  const anchor = useCallback(() => (opener ? pointAround(opener, point.alignRight) : point), [point, opener]);

  useLayoutEffect(() => {
    if (menu.current) placeMenu(menu.current, anchor());
    menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus({ preventScroll: true });
  }, [anchor]);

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
      {detail && <p className="menu__detail"><bdi>{detail}</bdi></p>}
      <ul className="menu__list" role="none">
        {items.map((item) => (
          <li key={item.id} role="none" className={item.separated ? "menu__separated" : undefined}>
            <button className="menu__item menu__item--profile" role="menuitem" type="button" onClick={item.onSelect}>
              <span className="menu__label">{item.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

