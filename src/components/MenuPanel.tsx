import { useEffect, useLayoutEffect, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { endInsideRow, followAnchor, markEdges, placeMenu, showRow, type MenuPoint } from "./menuPlacement.ts";
import { Sheet } from "./Sheet.tsx";

interface MenuPanelProps {
  menu: RefObject<HTMLDivElement | null>;
  // A bottom sheet with a heading and Close, or a small panel by its button.
  asSheet: boolean;
  name: string;
  // The sheet's heading, where it isn't the menu's name.
  heading?: string;
  // The rows stand under a field that narrows them, in a menu of their own.
  hasFilter?: boolean;
  // The rows are a menu of their own, named there, so that a line said above them is no part of it.
  rowsApart?: boolean;
  // Set where it holds words to read, not rows to choose: it is a dialog and not a menu, described by these.
  textId?: string;
  // Where the small panel stands, read afresh as the page moves.
  anchor: () => MenuPoint;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onFocus?: (event: FocusEvent<HTMLDivElement>) => void;
  // The sheet is one level in, with a way back.
  onBack?: () => void;
  // The sheet's Close, a tap beside it, or Escape outside its rows.
  onClose: () => void;
  children: ReactNode;
}

// Keeps the row in focus in view, the edges marked and a row cut at the foot as the sheet's list grows or shrinks with
// the window.
function followSize(menu: HTMLElement): () => void {
  const sizes = new ResizeObserver(() => {
    markEdges(menu);
    showRow(menu, document.activeElement);
  });
  for (const list of menu.querySelectorAll(".menu__list")) sizes.observe(list);
  const fit = () => endInsideRow(menu);
  window.addEventListener("resize", fit);
  return () => {
    sizes.disconnect();
    window.removeEventListener("resize", fit);
  };
}

// The one shape every menu opened from a button takes: the same rows in a bottom sheet or in a panel by the button.
export function MenuPanel({ menu, asSheet, name, heading = name, hasFilter = false, rowsApart = false, textId, anchor, onKeyDown, onFocus, onBack, onClose, children }: MenuPanelProps) {
  // Placed again each time its rows change, so a panel above its button stays by it and its edges are marked afresh.
  useLayoutEffect(() => {
    if (!menu.current) return;
    if (asSheet) markEdges(menu.current);
    else placeMenu(menu.current, anchor());
  });

  // The first anchor reads the button afresh each time, so it serves for as long as the menu is open.
  useEffect(() => {
    if (!menu.current) return;
    return asSheet ? followSize(menu.current) : followAnchor(menu.current, anchor);
  }, [asSheet]);

  const shared = { ref: menu, onKeyDown, onFocus, onScrollCapture: () => { if (menu.current) markEdges(menu.current); } };
  const holdsRows = !hasFilter && !rowsApart && !textId;
  if (!asSheet && rowsApart) return <div {...shared} className="menu" popover="manual">{children}</div>;
  if (!asSheet) return <div {...shared} className="menu" role={holdsRows ? "menu" : "dialog"} aria-label={name} aria-describedby={textId} popover="manual">{children}</div>;
  return (
    <Sheet title={heading} place="bottom" describedBy={textId} onBack={onBack} onClose={onClose}>
      {() => <div {...shared} className="menu-sheet" role={holdsRows ? "menu" : undefined} aria-label={holdsRows ? name : undefined}>{children}</div>}
    </Sheet>
  );
}

// Closes the sheet at once, not when React next draws: until then the page beneath can't take focus back.
export function closeSheet(menu: HTMLElement | null): void {
  menu?.closest("dialog")?.close();
}
