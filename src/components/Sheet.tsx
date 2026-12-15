import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

interface SheetProps {
  title: string;
  // "full" fills a narrow window; "bottom" rises from the foot of it.
  place: "full" | "bottom";
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}

// A modal sheet: Tab and Shift+Tab go round inside it, never out to the browser's own controls; Escape or Close closes
// it, and focus returns to what opened it. Focus starts on the choice in use, where the sheet marks one, rather than on
// Close. The page underneath stays still while it is open (sheet.css).
export function Sheet({ title, place, onClose, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);

  const close = () => dialog.current?.close();

  function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const stops = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button, input, [tabindex='0']") ?? []);
    const first = stops.at(0);
    const last = stops.at(-1);
    const leaving = event.shiftKey ? document.activeElement === first : document.activeElement === last;
    if (!leaving) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }

  return (
    <dialog
      ref={dialog}
      className={`sheet-dialog sheet-dialog--${place}`}
      aria-labelledby={heading}
      onClose={onClose}
      onKeyDown={keepTabInside}
      onClick={(event) => {
        // A tap on the shade around the sheet closes it.
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="sheet-dialog__body">
        <span className="sheet-dialog__handle" aria-hidden="true" />
        <div className="sheet-dialog__head">
          <h2 className="sheet__title" id={heading}>{title}</h2>
          <button className="icon-button sheet-dialog__close" type="button" aria-label={words["action.close"]()} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children(close)}
      </div>
    </dialog>
  );
}
