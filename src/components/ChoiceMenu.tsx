import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./Icons.tsx";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { endInsideRow, pointAround, showRow } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";

export interface Choice {
  id: string;
  label: string;
  // Said after the label in secondary text, such as a season's state.
  detail?: string;
  // Said only to a screen reader.
  description?: string;
  // The label is at most two lines, with the detail under it even in a sheet.
  stacked?: boolean;
  // Why it can't be chosen, under its label and led by an alert.
  alert?: string;
  selected?: boolean;
  disabled?: boolean;
  // Stays at the top while the rest scroll under it, as Subtitles' Off does.
  pinned?: boolean;
}

// A field that heads a long list and narrows it as the viewer types.
export interface ChoiceFilter {
  name: string;
  placeholder: string;
  // The one row that says nothing matches `text`.
  none: (text: string) => string;
}

function matching(choices: readonly Choice[], text: string): Choice[] {
  const wanted = text.trim().toLocaleLowerCase();
  return choices.filter((choice) => choice.label.toLocaleLowerCase().includes(wanted));
}

interface ChoiceMenuProps {
  name: string;
  button: ReactNode;
  choices: readonly Choice[];
  onPick: (id: string) => void;
  className?: string;
  // Where the button's words alone don't say what it chooses.
  buttonName?: string;
  // A title page's choice rows close on Tab, unchanged, as the title menu does.
  closesOnTab?: boolean;
  filter?: ChoiceFilter;
  // A bottom sheet at any width, as Films' and Shows' sort is wherever its pill shows.
  alwaysSheet?: boolean;
  // One line under the rows about what a choice does.
  foot?: string;
  // May grow past the usual height, to show all its choices where there is room.
  tall?: boolean;
  // The button is a stop for the Tab key of the panel around it.
  tabStop?: boolean;
}

interface MenuChoiceProps {
  choice: Choice;
  asSheet: boolean;
  onChoose: (id: string) => void;
  buttonId?: string;
}

export function MenuChoice({ choice, asSheet, onChoose, buttonId }: MenuChoiceProps) {
  const id = useId();
  const detail = choice.detail ? `${id}-detail` : undefined;
  const about = choice.description ? `${id}-about` : undefined;
  const alert = choice.alert ? `${id}-alert` : undefined;
  const lines = (
    <>
      <span id={`${id}-name`}>{choice.label}</span>
      {choice.detail && <span className="menu__detail" id={detail}>{choice.detail}</span>}
    </>
  );
  return (
    <li role="none">
      <button
        className={asSheet ? "sheet-row" : "menu__item menu__item--choice"}
        id={buttonId}
        type="button"
        role="menuitemradio"
        aria-checked={choice.selected ?? false}
        aria-disabled={choice.disabled ?? false}
        // A detail, an alert or a description describes its row, so the row's name stays its label.
        aria-labelledby={detail || alert ? `${id}-name` : undefined}
        aria-describedby={[detail, alert, about].filter(Boolean).join(" ") || undefined}
        onClick={() => {
          if (!choice.disabled) onChoose(choice.id);
        }}
      >
        {choice.stacked ? <span className="menu__words">{lines}</span> : lines}
        {choice.alert && <span className="menu__alert" id={alert}><Icon name="alert" />{choice.alert}</span>}
        {choice.selected && <Icon name="chosen" />}
      </button>
      {about && <span id={about} hidden>{choice.description}</span>}
    </li>
  );
}

// A button with a menu of choices, one of them in use.
export function ChoiceMenu({ name, button, choices, onPick, className, buttonName, closesOnTab = false, filter, alwaysSheet = false, foot, tall, tabStop = false }: ChoiceMenuProps) {
  const narrow = useMenuSheet();
  const asSheet = alwaysSheet || narrow;
  const ids = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // Keys in an input method's candidate window belong to it, not to the menu.
  const composing = useRef(false);
  // The id of the row or field last in focus: it takes focus again when the window's width gives the menu its other shape.
  const lastFocused = useRef("");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  function close() {
    closeSheet(menu.current);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    setText("");
    composing.current = false;
    lastFocused.current = "";
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']:not([aria-disabled='true'])") ?? []);
    const first = items.find((item) => item.getAttribute("aria-checked") === "true") ?? items[0];
    // By its button, a menu with a filter starts in the field, with the row in use still brought into view. A sheet
    // starts on that row, so a phone's keyboard comes up only once the viewer taps the field.
    const start = document.getElementById(lastFocused.current) ?? (asSheet ? null : field.current) ?? first;
    start?.focus({ preventScroll: true });
    if (menu.current) {
      // Cut first, so that a row the cut would hide counts as out of view.
      endInsideRow(menu.current);
      showRow(menu.current, (start === field.current ? first : start) ?? null, true);
      endInsideRow(menu.current);
    }
    // A sheet's shade takes the presses beside it.
    if (asSheet) return;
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
  }, [open, asSheet]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // In a sheet Tab goes round the sheet's own stops.
    if (asSheet && event.key === "Tab") return;
    // A row that can't be chosen is still reached, so it can be read.
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    // Keys typed in the filter field belong to it, except the way down to the rows and Escape.
    if (document.activeElement === field.current) {
      if (event.nativeEvent.isComposing || composing.current) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        items[0]?.focus({ preventScroll: true });
        if (menu.current) showRow(menu.current, items[0] ?? null);
      } else if (event.key === "Escape" && text !== "") {
        // Escape clears what was typed first; a second one closes the menu.
        event.preventDefault();
        setText("");
      } else if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "Tab" && closesOnTab) {
        close();
      } else if (event.key === "ArrowUp" || event.key === "Tab") {
        event.preventDefault();
      }
      return;
    }
    // From the first row, up goes back to the field.
    if (event.key === "ArrowUp" && index === 0 && field.current) {
      event.preventDefault();
      field.current.focus({ preventScroll: true });
      return;
    }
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

  function pick(id: string) {
    closeSheet(menu.current);
    setOpen(false);
    onPick(id);
    trigger.current?.focus({ preventScroll: true });
  }

  // A pinned row stays at the top whatever is typed; the filter narrows the rest. Under a sheet's filter none is pinned.
  const pins = !(asSheet && filter);
  const pinned = choices.filter((choice) => pins && choice.pinned);
  const unpinned = choices.filter((choice) => !pinned.includes(choice));
  const scrolling = filter ? matching(unpinned, text) : unpinned;
  const row = (choice: Choice) => <MenuChoice key={choice.id} buttonId={`${ids}-row-${choice.id}`} choice={choice} asSheet={asSheet} onChoose={pick} />;
  const lists = (
    <>
      {pinned.length > 0 && <ul className="menu__list menu__list--pinned" role="none">{pinned.map(row)}</ul>}
      <ul className="menu__list" role="none">{scrolling.map(row)}</ul>
    </>
  );

  return (
    <div className="choice-menu">
      <button
        className={className ?? "button button--quiet"}
        type="button"
        ref={trigger}
        aria-label={buttonName}
        data-tab-stop={tabStop ? "" : undefined}
        aria-haspopup={filter || asSheet ? "dialog" : "menu"}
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
        <MenuPanel
          menu={menu}
          asSheet={asSheet}
          name={name}
          hasFilter={filter !== undefined}
          rowsApart={foot !== undefined}
          anchor={() => ({ ...pointAround(trigger.current), tall })}
          onKeyDown={onKeyDown}
          onClose={close}
          onFocus={(event) => { lastFocused.current = event.target.id; }}
        >
          {filter && (
            <div className="menu__filter">
              <Icon name="search" />
              <input
                id={`${ids}-field`}
                ref={field}
                type="text"
                autoComplete="off"
                aria-label={filter.name}
                placeholder={filter.placeholder}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={() => { composing.current = false; }}
              />
            </div>
          )}
          {filter || foot ? (
            <div className="menu__body" role="menu" aria-label={name}>
              {lists}
            </div>
          ) : (
            lists
          )}
          {foot && <p className="menu__foot">{foot}</p>}
          {filter && scrolling.length === 0 && <p className="menu__empty" role="status">{filter.none(text.trim())}</p>}
        </MenuPanel>
      )}
    </div>
  );
}
