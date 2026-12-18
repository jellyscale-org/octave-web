import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { breakpoints } from "../breakpoints.generated.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { swallow, swallowRestOfPress } from "./menuDismiss.ts";
import { followAnchor, markEdges, placeMenu, pointAround, showRow, type MenuPoint } from "./menuPlacement.ts";
import { Sheet } from "./Sheet.tsx";

const sheetQuery = `(max-width: ${breakpoints["ref.breakpoint.width.menu-sheet-max"]})`;

function subscribeSheet(change: () => void): () => void {
  const query = window.matchMedia(sheetQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Under 600 px the title's More is a bottom sheet, not a menu under its button.
function useMoreSheet(): boolean {
  return useSyncExternalStore(subscribeSheet, () => window.matchMedia(sheetQuery).matches);
}

function versionInUse(versions: readonly Choice[]): Choice | undefined {
  return versions.find((choice) => choice.selected) ?? versions[0];
}

interface TitleMoreProps {
  // The title whose versions these are: the sheet's heading.
  name: string;
  versions: readonly Choice[];
  onPick: (id: string) => void;
  // Opened to choose another version: More starts open at its versions, with focus on this one.
  openAt?: string;
}

// A title's More: Version alone, and only where there is a version to choose. Choosing one applies at once.
export function TitleMore({ name, versions, onPick, openAt }: TitleMoreProps) {
  const asSheet = useMoreSheet();
  const button = useRef<HTMLButtonElement>(null);
  const [point, setPoint] = useState<MenuPoint>();
  // The version focus starts on, for the first opening alone.
  const [focusId, setFocusId] = useState(openAt);
  const open = point !== undefined;

  useLayoutEffect(() => {
    if (openAt !== undefined) setPoint(pointAround(button.current));
  }, [openAt]);

  function close() {
    setPoint(undefined);
    setFocusId(undefined);
    button.current?.focus({ preventScroll: true });
  }

  function openMenu() {
    if (open) return;
    setPoint(pointAround(button.current));
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    openMenu();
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
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          openMenu();
        }}
      >
        <Icon name="more" />
      </button>
      {open && asSheet && (
        <Sheet title={name} place="bottom" onClose={close}>
          {(closeSheet) => (
            <MoreSteps
              versions={versions}
              focusId={focusId}
              onPick={(id) => {
                onPick(id);
                closeSheet();
              }}
            />
          )}
        </Sheet>
      )}
      {open && !asSheet && point && <MoreMenu name={name} versions={versions} focusId={focusId} point={point} anchor={() => pointAround(button.current)} onPick={pick} onClose={close} onBack={() => setFocusId(undefined)} />}
    </div>
  );
}

interface StepsProps {
  versions: readonly Choice[];
  // Opens at the versions, with focus on this one.
  focusId?: string;
  onPick: (id: string) => void;
}

// The Version row, then the versions it opens, in the same panel. Escape goes back to the row before it closes.
function MoreMenu({ name, versions, focusId, point, anchor, onPick, onClose, onBack }: StepsProps & { name: string; point: MenuPoint; anchor: () => MenuPoint; onClose: () => void; onBack: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState(focusId !== undefined);
  const inUse = versionInUse(versions);
  const focusAt = versions.findIndex((choice) => choice.id === focusId);

  useLayoutEffect(() => {
    if (!menu.current) return;
    placeMenu(menu.current, anchor());
    const asked = menu.current.querySelectorAll<HTMLElement>("[role='menuitemradio']")[focusAt];
    const chosen = listing ? (asked ?? menu.current.querySelector<HTMLElement>("[aria-checked='true']") ?? menu.current.querySelector<HTMLElement>("[role='menuitemradio']")) : menu.current.querySelector<HTMLElement>("[role='menuitem']");
    chosen?.focus({ preventScroll: true });
    showRow(menu.current, chosen, true);
  }, [point, listing, focusAt]);

  // The first anchor reads the button afresh each time, so it serves for as long as the menu is open.
  useEffect(() => {
    if (menu.current) return followAnchor(menu.current, anchor);
  }, []);

  // A press outside only closes the menu: nothing beneath is pressed, followed or opened, and More takes focus back.
  useEffect(() => {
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
  }, [onClose]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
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
    <div
      className="menu menu--more"
      role="menu"
      aria-label={name}
      ref={menu}
      popover="manual"
      onKeyDown={onKeyDown}
      onScrollCapture={(event) => markEdges(event.currentTarget)}
    >
      <ul className="menu__list" role="none">
        {listing ? (
          versions.map((choice) => (
            <li key={choice.id} role="none">
              <button
                className="menu__item menu__item--choice"
                type="button"
                role="menuitemradio"
                aria-checked={choice.selected ?? false}
                onClick={() => onPick(choice.id)}
              >
                {choice.label}
              </button>
            </li>
          ))
        ) : (
          <li role="none">
            <button className="menu__item menu__item--more" type="button" role="menuitem" onClick={() => setListing(true)}>
              <span>{words["heading.version"]()}</span>{" "}
              <span className="menu__help">{inUse?.label ?? ""}</span>
              <Icon name="caret-right" />
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function MoreSteps({ versions, focusId, onPick }: StepsProps) {
  const steps = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState(focusId !== undefined);
  const inUse = versionInUse(versions);

  useLayoutEffect(() => {
    if (!listing) return;
    const chosen = steps.current?.querySelector<HTMLElement>("[data-autofocus]") ?? steps.current?.querySelector<HTMLElement>("[aria-pressed='true']") ?? steps.current?.querySelector<HTMLElement>("button");
    chosen?.focus({ preventScroll: true });
  }, [listing]);

  return (
    <div ref={steps}>
      {listing ? (
        <ul className="more-sheet">
          {versions.map((choice) => (
            <li key={choice.id}>
              <button
                className="sheet-row"
                type="button"
                aria-pressed={choice.selected ?? false}
                data-autofocus={choice.id === focusId ? "" : undefined}
                onClick={() => onPick(choice.id)}
              >
                {choice.label}
                {choice.selected && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <button className="sheet-row more-sheet__row" type="button" data-autofocus="" onClick={() => setListing(true)}>
          <span>{words["heading.version"]()}</span>{" "}
          <span className="more-sheet__value">
            {inUse?.label ?? ""}
            <Icon name="caret-right" />
          </span>
        </button>
      )}
    </div>
  );
}
