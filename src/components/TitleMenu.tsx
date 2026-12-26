import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router";
import { useViewer } from "../data/viewer.tsx";
import { goSideways } from "../player/sideways.ts";
import { words } from "../words.ts";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { menuItems, type MenuItem, type MenuTarget } from "./menuItems.ts";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { pointAround, type MenuPoint } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";

const holdMilliseconds = 500;
const moveTolerance = 10;

interface Point {
  x: number;
  y: number;
}

// A card, an episode row or a More button: the same menu opens from each.
export function TitleMenu({ target, children }: { target: MenuTarget; children: ReactNode }) {
  const viewer = useViewer();
  const navigate = useNavigate();
  const asSheet = useMenuSheet();
  const anchor = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const hold = useRef<number | null>(null);
  const holdStart = useRef<Point>({ x: 0, y: 0 });
  const suppressClick = useRef(false);
  const ignoreRelease = useRef(false);
  const openingEvent = useRef<Event | null>(null);
  const openingGesture = useRef(false);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [point, setPoint] = useState<MenuPoint>({ x: 0, y: 0, flipY: 0 });

  const items = menuItems(target, viewer);

  function stopHold() {
    document.removeEventListener("scroll", stopHold, true);
    if (hold.current === null) return;
    window.clearTimeout(hold.current);
    hold.current = null;
  }

  useEffect(() => stopHold, []);

  function openAt(location?: Point, keepRelease = false) {
    ignoreRelease.current = keepRelease;
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && anchor.current?.contains(active);
    opener.current = inside ? active : anchor.current?.querySelector<HTMLElement>("a, button") ?? null;
    // At the pointer that opened it; else under the control that did, as the wrapper has no box of its own.
    setPoint(location ? { x: location.x, y: location.y, flipY: location.y } : pointAround(opener.current));
    setOpen(true);
  }

  function close(returnFocus = true) {
    closeSheet(menu.current);
    setOpen(false);
    setConfirming(false);
    openingGesture.current = false;
    if (returnFocus) opener.current?.focus({ preventScroll: true });
  }

  // Opened from a control, it follows that control as the page scrolls or the window resizes; opened at the pointer,
  // it stays at that point, kept inside the window.
  const atPointer = point.y === point.flipY;

  useEffect(() => {
    for (const button of anchor.current?.querySelectorAll("[data-menu-open]") ?? []) {
      button.setAttribute("aria-haspopup", asSheet ? "dialog" : "menu");
      button.setAttribute("aria-expanded", String(open));
    }
  }, [open, asSheet]);

  useEffect(() => {
    if (confirming) {
      dialog.current?.querySelector<HTMLElement>("button")?.focus();
      return;
    }
    if (open) menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
  }, [open, confirming, asSheet]);

  // The event that dismissed the menu may not also press what was underneath it.
  useEffect(() => {
    if (!open && !confirming) return;
    // A sheet's shade takes the presses beside it.
    if (open && asSheet) return;
    function guard(event: Event) {
      if (event === openingEvent.current) {
        openingEvent.current = null;
        return;
      }
      // The mouse sends mouseup and auxclick after contextmenu: they belong to the opening press.
      if (openingGesture.current && (event.type === "mouseup" || event.type === "auxclick")) return;
      if (event.type === "click") openingGesture.current = false;
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (menu.current?.contains(node) || dialog.current?.contains(node)) return;
      if (anchor.current?.contains(node) && ignoreRelease.current && event.type !== "pointerdown") {
        if (event.type === "click") {
          event.preventDefault();
          event.stopPropagation();
          ignoreRelease.current = false;
          suppressClick.current = false;
        }
        return;
      }
      swallow(event);
      if (event.type !== "click") swallowRestOfPress();
      close();
    }
    const names = ["pointerdown", "mousedown", "mouseup", "click", "auxclick", "contextmenu"];
    for (const name of names) document.addEventListener(name, guard, true);
    return () => {
      for (const name of names) document.removeEventListener(name, guard, true);
    };
  }, [open, confirming, asSheet]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      if (open) return;
      suppressClick.current = false;
      openAt();
    }
  }

  function onContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (event.shiftKey) return;
    event.preventDefault();
    if (open || confirming) return;
    // Some browsers send this for a held finger, before or instead of the timed hold.
    if (hold.current !== null) {
      stopHold();
      suppressClick.current = true;
      openAt(holdStart.current, true);
      return;
    }
    suppressClick.current = false;
    openingGesture.current = true;
    openingEvent.current = event.nativeEvent;
    openAt({ x: event.clientX, y: event.clientY });
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    // A finger resting on a row of the open menu is a slow press there, not another hold on the card.
    if (event.pointerType !== "touch" || open) return;
    holdStart.current = { x: event.clientX, y: event.clientY };
    const start = holdStart.current;
    document.addEventListener("scroll", stopHold, true);
    hold.current = window.setTimeout(() => {
      hold.current = null;
      suppressClick.current = true;
      openAt(start, true);
    }, holdMilliseconds);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (hold.current === null) return;
    const moved = Math.hypot(event.clientX - holdStart.current.x, event.clientY - holdStart.current.y);
    if (moved > moveTolerance) stopHold();
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    const node = event.target;
    if (node instanceof Element && node.closest("[data-menu-open]") && !suppressClick.current) {
      event.preventDefault();
      event.stopPropagation();
      openAt();
      return;
    }
    if (!suppressClick.current) return;
    if (event.detail === 0) {
      // A key or an assistive technology's activation is never the finger's click.
      suppressClick.current = false;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = false;
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // In a sheet Tab goes round the sheet's own stops.
    if (asSheet && event.key === "Tab") return;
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
    else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      event.preventDefault();
      close();
    }
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const buttons = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button") ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    const step = event.shiftKey ? -1 : 1;
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  }

  function act(item: MenuItem) {
    if (item.action === "clear") {
      setOpen(false);
      setConfirming(true);
      return;
    }
    if (item.action === "remove") {
      // Continue watching lists the title, even when an episode's menu removes it.
      viewer.remove(target.title.id);
      close(false);
      if (target.afterRemove) window.requestAnimationFrame(target.afterRemove);
      else opener.current?.focus({ preventScroll: true });
      return;
    }
    if (item.action === "mark") {
      viewer.mark(target.key, !viewer.isWatched(target.key, target.watched));
      close();
      return;
    }
    close(false);
    if (item.to) navigate(item.to);
  }

  return (
    <div
      className="menu-anchor"
      data-menu-anchor
      ref={anchor}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopHold}
      onPointerCancel={stopHold}
      onClickCapture={onClickCapture}
    >
      {children}
      {open && items.length > 0 && (
        <MenuPanel
          menu={menu}
          asSheet={asSheet}
          name={`${words["action.more"]()}: ${target.title.name}`}
          heading={target.title.name}
          anchor={() => (atPointer ? point : pointAround(opener.current))}
          onKeyDown={onMenuKeyDown}
          onClose={() => close()}
        >
          <ul className="menu__list" role="none">
            {items.map((item) => (
              <li key={item.action} role="none">
                {item.to ? (
                  <Link
                    className={asSheet ? "sheet-row" : "menu__item"}
                    role="menuitem"
                    to={item.to}
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noopener noreferrer" : undefined}
                    onClick={(event) => {
                      if (item.action === "resume" || item.action === "startOver") goSideways(event);
                      close(Boolean(item.external));
                    }}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <button className={asSheet ? "sheet-row" : "menu__item"} role="menuitem" type="button" onClick={() => act(item)}>
                    {item.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </MenuPanel>
      )}
      {confirming && (
        <div className="sheet-scrim">
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-place-title"
            aria-describedby="clear-place-body"
            ref={dialog}
            onKeyDown={onDialogKeyDown}
          >
            <h2 className="sheet__title" id="clear-place-title">
              {words["clearPlace.title"]({ title: target.title.name })}
            </h2>
            <p className="sheet__body" id="clear-place-body">{words["clearPlace.body"]()}</p>
            <div className="sheet__actions">
              <button className="button button--secondary" type="button" onClick={() => close()}>{words["action.cancel"]()}</button>
              <button
                className="button button--primary"
                type="button"
                onClick={() => {
                  viewer.clear(target.key);
                  close();
                }}
              >
                {words["action.clearPlace"]()}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export type { MenuTarget };
