import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Narrow takes the phone's layout: the sort pill at the window's foot and the letter strip; wide has the letter index, folded where short.
export type BrowseLayout = "narrow" | "wide";

function narrowQuery() {
  const width = getComputedStyle(document.documentElement).getPropertyValue("--ref-breakpoint-width-content-narrow-max").trim();
  return `(max-width: ${width})`;
}

function layoutNow(): BrowseLayout {
  return window.matchMedia(narrowQuery()).matches ? "narrow" : "wide";
}

// Focuses the visible control with this key, or the first button inside it.
export function focusControl(key: string) {
  const found = Array.from(document.querySelectorAll<HTMLElement>(`[data-control="${CSS.escape(key)}"]`));
  const visible = found.find((element) => element.getClientRects().length > 0);
  if (!visible) return;
  const target = visible.matches("button, [tabindex]") ? visible : (visible.querySelector<HTMLElement>('[tabindex="0"]') ?? visible.querySelector<HTMLElement>("button"));
  target?.focus({ preventScroll: true });
}

// The layout follows the window; a control that had focus keeps it when the layout redraws it elsewhere.
export function useBrowseLayout(): BrowseLayout {
  const [layout, setLayout] = useState(layoutNow);
  const focused = useRef<string | undefined>(undefined);

  useEffect(() => {
    const list = window.matchMedia(narrowQuery());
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
