import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { noteCard } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { changeWatching, refusedWords } from "../data/watchActions.ts";
import { goSideways } from "../player/sideways.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { menuItems, type MenuChange, type MenuTarget } from "./menuItems.ts";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { pointAround, type MenuPoint } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";

const holdMilliseconds = 500;
const moveTolerance = 10;
// How long a marked poster's row reads "Watched" before its menu closes.
const confirmMilliseconds = 1200;

interface Point {
  x: number;
  y: number;
}

const accepted = {
  mark: words["toast.markedWatched"],
  unmark: words["toast.markedNotWatched"],
  remove: words["toast.removedFromContinue"],
};

function isDrawn(control: HTMLElement): boolean {
  return control.getClientRects().length > 0;
}

// Focus goes back here when the menu closes: the control pressed, else the one that has focus, else the menu's own
// button, or the first control where that button isn't drawn, as on a touch screen.
function openerIn(anchor: HTMLElement | null, pressed?: HTMLElement): HTMLElement | null {
  if (pressed) return pressed;
  const active = document.activeElement;
  if (active instanceof HTMLElement && anchor?.contains(active)) return active;
  const button = anchor?.querySelector<HTMLElement>("[data-menu-open]");
  if (button && isDrawn(button)) return button;
  return anchor?.querySelector<HTMLElement>("a, button") ?? null;
}

// Under the control that opened it, as the wrapper has no box of its own; under a dots button, their right edges level.
function pointBy(opener: HTMLElement | null): MenuPoint {
  return pointAround(opener, opener?.hasAttribute("data-menu-open"));
}

// A card, the lead or a More button: the same menu opens from each.
export function TitleMenu({ target, children }: { target: MenuTarget; children: ReactNode }) {
  const viewer = useViewer();
  const asSheet = useMenuSheet();
  const anchor = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const hold = useRef<number | null>(null);
  const holdStart = useRef<Point>({ x: 0, y: 0 });
  const suppressClick = useRef(false);
  const ignoreRelease = useRef(false);
  const openingEvent = useRef<Event | null>(null);
  const openingGesture = useRef(false);
  const [open, setOpen] = useState(false);
  // The row just marked reads "Watched" until the menu closes itself.
  const [confirmed, setConfirmed] = useState(false);
  const closing = useRef<number>(undefined);
  // Each failure is a new line, so the same words are heard again.
  const [failure, setFailure] = useState<{ message: string; attempt: number } | null>(null);
  const [point, setPoint] = useState<MenuPoint>({ x: 0, y: 0, flipY: 0 });
  const [openerKey, setOpenerKey] = useState<string>();

  const items = menuItems(target, viewer);
  const rowClass = asSheet ? "sheet-row" : "menu__item";
  const name = words["action.moreFor"]({ title: target.title.name });

  function stopHold() {
    document.removeEventListener("scroll", stopHold, true);
    if (hold.current === null) return;
    window.clearTimeout(hold.current);
    hold.current = null;
  }

  useEffect(() => stopHold, []);
  useEffect(() => () => window.clearTimeout(closing.current), []);

  function forgetConfirmation() {
    window.clearTimeout(closing.current);
    setConfirmed(false);
  }

  function openAt(location?: Point, keepRelease = false, pressed?: HTMLElement) {
    ignoreRelease.current = keepRelease;
    opener.current = openerIn(anchor.current, pressed);
    setOpenerKey(opener.current?.dataset.focusKey ?? opener.current?.dataset.openerKey);
    // At the pointer that opened it; else by the control that did.
    setPoint(location ? { x: location.x, y: location.y, flipY: location.y } : pointBy(opener.current));
    forgetConfirmation();
    setFailure(null);
    setOpen(true);
  }

  function close(returnFocus = true) {
    forgetConfirmation();
    closeSheet(menu.current);
    setOpen(false);
    openingGesture.current = false;
    if (!returnFocus) return;
    // The page may have drawn the opener anew while the menu was open.
    const back = opener.current?.isConnected ? opener.current : openerIn(anchor.current);
    back?.focus({ preventScroll: true });
  }

  // The viewer may have moved on while the row read "Watched": focus goes back only if it is still in the menu, or nowhere.
  function closeConfirmed() {
    const focused = document.activeElement;
    const panel = menu.current?.closest("dialog") ?? menu.current;
    close(!focused || focused === document.body || Boolean(panel?.contains(focused)));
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
    if (open) menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
  }, [open, asSheet]);

  // The event that dismissed the menu may not also press what was underneath it.
  useEffect(() => {
    // A sheet's shade takes the presses beside it.
    if (!open || asSheet) return;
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
      if (menu.current?.contains(node)) return;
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
  }, [open, asSheet]);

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
    if (open) return;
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
    const button = node instanceof Element ? node.closest<HTMLElement>("[data-menu-open]") : null;
    if (button && !suppressClick.current) {
      event.preventDefault();
      event.stopPropagation();
      openAt(undefined, false, button);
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

  // Nothing changes until the server says yes. A failure keeps the menu open and says so above its rows; one that comes
  // once the viewer has closed the menu is said as a message instead.
  async function change({ action, titleId, confirms }: MenuChange) {
    if (titleId === undefined || confirmed) return;
    const outcome = await changeWatching(action, titleId);
    if (outcome === "stale") return;
    const stillOpen = menu.current !== null;
    if (outcome === "failed" && stillOpen) {
      setFailure((last) => ({ message: refusedWords(action), attempt: (last?.attempt ?? 0) + 1 }));
      return;
    }
    viewer.notify(outcome === "done" ? accepted[action]() : refusedWords(action));
    if (stillOpen && outcome === "done" && confirms) {
      setFailure(null);
      setConfirmed(true);
      closing.current = window.setTimeout(closeConfirmed, confirmMilliseconds);
      return;
    }
    if (stillOpen) close();
    if (outcome === "done") target.onAccepted?.();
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
          name={name}
          rowsApart
          heading={target.title.name}
          anchor={() => (atPointer ? point : pointBy(opener.current))}
          onKeyDown={onMenuKeyDown}
          onClose={() => close()}
        >
          {failure && <p className="menu__failure menu__alert" role="alert" key={failure.attempt}><Icon name="alert" />{failure.message}</p>}
          <div className="menu__body" role="menu" aria-label={name}>
            <ul className="menu__list" role="none">
              {items.map((item) => (
                // Marking and marking back are one row, which keeps its button and so its focus.
                <li key={item.action === "unmark" ? "mark" : item.action} role="none">
                  {"to" in item ? (
                    <Link
                      className={rowClass}
                      role="menuitem"
                      // Back from the page it opens returns focus to the control the menu opened from.
                      data-opener-key={openerKey}
                      to={item.to}
                      target={item.external ? "_blank" : undefined}
                      rel={item.external ? "noopener noreferrer" : undefined}
                      onClick={(event) => {
                        if (item.action === "resume" || item.action === "startOver") goSideways(event);
                        // An episode's menu has rows of its own, and no card its page could show while it waits.
                        if (item.action === "details" && !target.rows) noteCard(target.title);
                        close(Boolean(item.external));
                      }}
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <button className={rowClass} role="menuitem" type="button" onClick={() => void change(item)}>
                      {confirmed && item.action !== "remove" ? (
                        <span className="menu__confirmed">
                          <Icon name="check-fill" />
                          {words["title.watched"]()}
                        </span>
                      ) : item.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </MenuPanel>
      )}
    </div>
  );
}

export type { MenuTarget };
