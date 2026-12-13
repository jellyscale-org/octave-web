import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { breakpoints } from "../breakpoints.generated.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { placeMenu, pointAbove, type MenuPoint } from "./menuPlacement.ts";
import { Sheet } from "./Sheet.tsx";

const sheetQuery = `(max-width: ${breakpoints["ref.breakpoint.width.menu-sheet-max"]})`;

function subscribeSheet(change: () => void): () => void {
  const query = window.matchMedia(sheetQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Under 600 px the title's More is a bottom sheet, not a menu above its button.
function useMoreSheet(): boolean {
  return useSyncExternalStore(subscribeSheet, () => window.matchMedia(sheetQuery).matches);
}

function versionInUse(versions: readonly Choice[]): Choice | undefined {
  return versions.find((choice) => choice.selected) ?? versions[0];
}

// "Version: 4K", as the row reads: its name, then the value in use.
function versionRowName(version: Choice | undefined): string {
  return `${words["heading.version"]()}: ${version?.label ?? ""}`;
}

interface TitleMoreProps {
  // The title whose versions these are: the sheet's heading.
  name: string;
  versions: readonly Choice[];
  onPick: (id: string) => void;
}

// A title's More: Version alone, and only where there is a version to choose. Choosing one applies at once.
export function TitleMore({ name, versions, onPick }: TitleMoreProps) {
  const asSheet = useMoreSheet();
  const button = useRef<HTMLButtonElement>(null);
  const [point, setPoint] = useState<MenuPoint>();
  const open = point !== undefined;

  function close() {
    setPoint(undefined);
    button.current?.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    setPoint(pointAbove(button.current));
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
        aria-haspopup={asSheet ? "dialog" : "menu"}
        aria-expanded={open}
        onClick={toggle}
      >
        <Icon name="more" />
      </button>
      {open && asSheet && (
        <Sheet title={name} place="bottom" onClose={close}>
          {(closeSheet) => (
            <MoreSteps
              versions={versions}
              onPick={(id) => {
                onPick(id);
                closeSheet();
              }}
            />
          )}
        </Sheet>
      )}
      {open && !asSheet && point && <MoreMenu name={name} versions={versions} point={point} onPick={pick} onClose={close} />}
    </div>
  );
}

interface StepsProps {
  versions: readonly Choice[];
  onPick: (id: string) => void;
}

// The Version row, then the versions it opens, in the same panel. Escape goes back to the row before it closes.
function MoreMenu({ name, versions, point, onPick, onClose }: StepsProps & { name: string; point: MenuPoint; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState(false);
  const inUse = versionInUse(versions);

  useLayoutEffect(() => {
    if (!menu.current) return;
    placeMenu(menu.current, point);
    const chosen = listing ? (menu.current.querySelector<HTMLElement>("[aria-checked='true']") ?? menu.current.querySelector<HTMLElement>("[role='menuitemradio']")) : menu.current.querySelector<HTMLElement>("[role='menuitem']");
    chosen?.focus({ preventScroll: true });
  }, [point, listing]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (position: number) => {
      event.preventDefault();
      items[(position + items.length) % items.length]?.focus();
    };
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(items.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      if (listing) setListing(false);
      else onClose();
    } else if (event.key === "Tab") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div className="menu menu--more" role="menu" aria-label={name} ref={menu} onKeyDown={onKeyDown}>
      <ul className="menu__list">
        {listing ? (
          versions.map((choice) => (
            <li key={choice.id}>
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
          <li>
            <button
              className="menu__item menu__item--more"
              type="button"
              role="menuitem"
              aria-label={versionRowName(inUse)}
              onClick={() => setListing(true)}
            >
              <span>{words["heading.version"]()}</span>
              <span className="menu__help">{inUse?.label ?? ""}</span>
              <Icon name="caret-right" />
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function MoreSteps({ versions, onPick }: StepsProps) {
  const steps = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState(false);
  const inUse = versionInUse(versions);

  useLayoutEffect(() => {
    if (!listing) return;
    const chosen = steps.current?.querySelector<HTMLElement>("[aria-pressed='true']") ?? steps.current?.querySelector<HTMLElement>("button");
    chosen?.focus({ preventScroll: true });
  }, [listing]);

  return (
    <div ref={steps}>
      {listing ? (
        <ul className="more-sheet">
          {versions.map((choice) => (
            <li key={choice.id}>
              <button className="sheet-row" type="button" aria-pressed={choice.selected ?? false} onClick={() => onPick(choice.id)}>
                {choice.label}
                {choice.selected && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <button className="sheet-row more-sheet__row" type="button" aria-label={versionRowName(inUse)} data-autofocus="" onClick={() => setListing(true)}>
          <span>{words["heading.version"]()}</span>
          <span className="more-sheet__value">
            {inUse?.label ?? ""}
            <Icon name="caret-right" />
          </span>
        </button>
      )}
    </div>
  );
}
