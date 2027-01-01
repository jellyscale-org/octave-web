// The tracks a title page's Audio and Subtitles pills chose for the Play they start, and the subtitle chosen in the
// player since. The picks travel in the player entry's history state, so they last this one visit and no copied or
// shared link carries someone's track.

export interface Picks {
  readonly audioTrackId?: string;
  readonly subtitleTrackId?: string;
  // The viewer chose Off in the Subtitles pill or the player: no pick, and the film starts with subtitles off.
  readonly subtitlesOff?: boolean;
  // The versions this play has tried that the server couldn't convert fast enough, carried from Choose another version.
  readonly tried?: readonly string[];
  // The viewer chose the version by hand, so the Picture limit converts it and never swaps it.
  readonly versionPicked?: boolean;
  // The version the page showed without asking for it: what the profile keeps is looked up in its tracks.
  readonly shownVersionId?: string;
}

// The picks this player entry holds; a reload keeps them, a link opened elsewhere has none, and anything malformed is
// no pick at all.
export function picksOf(state: unknown): Picks {
  if (typeof state !== "object" || state === null) return {};
  const { audioTrackId, subtitleTrackId, subtitlesOff, tried, versionPicked, shownVersionId } = state as Record<string, unknown>;
  return {
    ...(typeof audioTrackId === "string" ? { audioTrackId } : {}),
    ...(typeof subtitleTrackId === "string" ? { subtitleTrackId } : {}),
    ...(subtitlesOff === true ? { subtitlesOff } : {}),
    ...(versionPicked === true ? { versionPicked } : {}),
    ...(typeof shownVersionId === "string" ? { shownVersionId } : {}),
    ...(Array.isArray(tried) && tried.every((id) => typeof id === "string") ? { tried: tried as string[] } : {}),
  };
}

// The subtitle the viewer chose in the player replaces the entry's own, so a reload plays it again; the title page's
// next Play writes a new entry with none. Written as the router keeps it, beside the entry's other fields.
export function keepSubtitles(subtitles: Pick<Picks, "subtitleTrackId" | "subtitlesOff">): void {
  const state: unknown = window.history.state;
  const entry = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  const { audioTrackId, tried, versionPicked } = picksOf(entry.usr);
  const usr = { ...(audioTrackId === undefined ? {} : { audioTrackId }), ...(tried === undefined ? {} : { tried }), ...(versionPicked ? { versionPicked } : {}), ...subtitles };
  window.history.replaceState({ ...entry, usr }, "");
}
