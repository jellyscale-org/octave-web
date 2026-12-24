import { useSyncExternalStore } from "react";
import { breakpoints } from "../breakpoints.generated.ts";

// A phone held sideways: wider than the tab bar's windows, and as short as the player's short screen (sideways.css).
const sidewaysQuery = `(min-width: calc(${breakpoints["ref.breakpoint.width.tab-bar-max"]} + 1px)) and (max-height: ${breakpoints["ref.breakpoint.height.player-short-max"]})`;

function subscribe(change: () => void): () => void {
  const query = window.matchMedia(sidewaysQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

export function useSideways(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(sidewaysQuery).matches);
}
