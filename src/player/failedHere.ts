import type { CannotPlay } from "../contract/models.ts";

// What this browser failed to play, stated with Play and with the question of what can play here.
// shortcut: kept for the open app only, so a reload asks the server for a failed version once more; keep it per
// device once a stored list is approved.
export const failedHere: CannotPlay[] = [];
