import { useId, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { useKeyboardReach } from "./useKeyboardReach.ts";

interface SheetProps {
  title: string;
  // "bottom" rises from the foot of a narrow window; "window" stands over the page, and fills a small one.
  place: "bottom" | "window";
  // A line under the heading. Its room is kept while there is nothing to say in it yet.
  line?: ReactNode;
  // The words read with the heading as the sheet opens, where it holds words rather than controls.
  describedBy?: string;
  // The sheet is one level in: a way back leads its heading, and Escape steps back before it closes.
  onBack?: () => void;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}

// Where Tab stops in a sheet, first to last. Arrows move among a menu's rows, so together they are one stop, the last:
// the row in focus, or the one in use.
function tabStops(dialog: HTMLElement): { stops: HTMLElement[]; row: HTMLElement | undefined } {
  const rows = Array.from(dialog.querySelectorAll<HTMLElement>("[role^='menuitem']"));
  const row = rows.find((item) => item === document.activeElement) ?? rows.find((item) => item.getAttribute("aria-checked") === "true") ?? rows[0];
  const others = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([role^='menuitem']), input, [tabindex='0']"));
  return { stops: row ? [...others, row] : others, row };
}

// A modal sheet: Tab and Shift+Tab go round inside it, never out to the browser's own controls; Escape or Close closes
// it, and focus returns to what opened it. It opens before its parents' own effects run, so a menu can put focus on
// its row in use rather than on Close. The page underneath stays still while it is open (sheet.css).
export function Sheet({ title, place, line, describedBy, onBack, onClose, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const pressOnShade = useRef(false);
  // A bottom sheet stands on the on-screen keyboard while that is up.
  const keyboardReach = useKeyboardReach(place === "bottom");

  useLayoutEffect(() => dialog.current?.showModal(), []);

  // Tells the opener at once: the dialog's own close event comes later, and would shut a menu opened again before it.
  function close() {
    dialog.current?.close();
    onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape" && onBack && !event.defaultPrevented) {
      event.preventDefault();
      onBack();
      return;
    }
    keepTabInside(event);
  }

  function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab" || !dialog.current) return;
    const { stops, row } = tabStops(dialog.current);
    const leaving = document.activeElement === stops.at(event.shiftKey ? 0 : -1);
    // The browser moves between stops itself, except among a menu's rows.
    if (!leaving && !row) return;
    event.preventDefault();
    const here = stops.findIndex((stop) => stop === document.activeElement);
    stops[(here + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
  }

  return (
    <dialog
      ref={dialog}
      className={`sheet-dialog sheet-dialog--${place}`}
      style={keyboardReach > 0 ? ({ "--keyboard-reach": `${keyboardReach}px` } as CSSProperties) : undefined}
      data-keyboard={keyboardReach > 0 ? "" : undefined}
      aria-labelledby={heading}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        if (onBack) onBack();
        else close();
      }}
      onClose={onClose}
      onKeyDown={onKeyDown}
      // A tap on the shade around the sheet closes it. A press that only starts or ends there, as when selecting text
      // out past a field, clicks the dialog too, and leaves it open.
      onMouseDown={(event) => { pressOnShade.current = event.target === event.currentTarget; }}
      onMouseUp={(event) => { if (event.target !== event.currentTarget) pressOnShade.current = false; }}
      onClick={(event) => { if (pressOnShade.current && event.target === event.currentTarget) close(); }}
    >
      <div className="sheet-dialog__body">
        {place !== "window" && <span className="sheet-dialog__handle" aria-hidden="true" />}
        <div className="sheet-dialog__head">
          {onBack && (
            <button className="icon-button sheet-dialog__back" type="button" aria-label={words["action.back"]()} onClick={onBack}>
              <Icon name="caret-left" />
            </button>
          )}
          <div>
            <h2 className="sheet__title" id={heading}>{title}</h2>
            {line !== undefined && <p className="sheet-dialog__line">{line}</p>}
          </div>
          <button className="icon-button sheet-dialog__close" type="button" aria-label={words["action.close"]()} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children(close)}
      </div>
    </dialog>
  );
}
