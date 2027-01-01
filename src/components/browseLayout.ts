import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { breakpoints } from "../breakpoints.generated.ts";

// Narrow takes the phone's layout: the filter and sort pill at the window's foot and the letter strip; wide has the letter index, folded where short.
export type BrowseLayout = "narrow" | "wide";

// As wide as the bottom sheet the pill opens.
const narrowQuery = `(max-width: ${breakpoints["ref.breakpoint.width.menu-sheet-max"]})`;

function layoutNow(): BrowseLayout {
  return window.matchMedia(narrowQuery).matches ? "narrow" : "wide";
}

// What the other layout has in place of a control: one pill holds the filters and the sort in a narrow window.
const inPlaceOf: Record<string, readonly string[]> = {
  "sort": ["filters"],
  "genre": ["filters"],
  "not-watched": ["filters"],
  "filters": ["not-watched"],
};

function visibleControl(key: string): HTMLElement | undefined {
  const found = Array.from(document.querySelectorAll<HTMLElement>(`[data-control="${CSS.escape(key)}"]`));
  return found.find((element) => element.getClientRects().length > 0);
}

// Focuses the visible control with this key or in its place, or the first button inside it.
export function focusControl(key: string) {
  const visible = [key, ...(inPlaceOf[key] ?? [])].map(visibleControl).find((control) => control !== undefined);
  if (!visible) return;
  const target = visible.matches("button, [tabindex]") ? visible : (visible.querySelector<HTMLElement>('[tabindex="0"]') ?? visible.querySelector<HTMLElement>("button"));
  target?.focus({ preventScroll: true });
}

// The layout follows the window; a control that had focus keeps it when the layout redraws it elsewhere.
export function useBrowseLayout(): BrowseLayout {
  const [layout, setLayout] = useState(layoutNow);
  const focused = useRef<string | undefined>(undefined);

  useEffect(() => {
    const list = window.matchMedia(narrowQuery);
    function update() {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      focused.current = active?.closest<HTMLElement>("[data-control]")?.dataset["control"];
      setLayout(layoutNow());
    }
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    const key = focused.current;
    focused.current = undefined;
    if (key) focusControl(key);
  }, [layout]);

  return layout;
}
