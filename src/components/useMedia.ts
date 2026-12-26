import { useCallback, useSyncExternalStore } from "react";
import { breakpoints } from "../breakpoints.generated.ts";

// Whether the window matches a media query, kept current as the window changes.
export function useMedia(media: string): boolean {
  const subscribe = useCallback((change: () => void) => {
    const query = window.matchMedia(media);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [media]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(media).matches);
}

const menuSheetQuery = `(max-width: ${breakpoints["ref.breakpoint.width.menu-sheet-max"]})`;

// Under 600 px wide a menu is a bottom sheet, not a small panel by its button.
export function useMenuSheet(): boolean {
  return useMedia(menuSheetQuery);
}
