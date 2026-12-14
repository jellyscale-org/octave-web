// The tracks a title page's Audio and Subtitles pills chose for the Play they start. The picks travel in the player
// entry's history state, so they last this one visit and no copied or shared link carries someone's track.

export interface Picks {
  readonly audioTrackId?: string;
  readonly subtitleTrackId?: string;
  // The viewer chose Off in the Subtitles pill: no pick, and the film starts with subtitles off.
  readonly subtitlesOff?: boolean;
}

// The picks this player entry holds; a reload keeps them, a link opened elsewhere has none, and anything malformed is
// no pick at all.
export function picksOf(state: unknown): Picks {
  if (typeof state !== "object" || state === null) return {};
  const { audioTrackId, subtitleTrackId, subtitlesOff } = state as Record<string, unknown>;
  return {
    ...(typeof audioTrackId === "string" ? { audioTrackId } : {}),
    ...(typeof subtitleTrackId === "string" ? { subtitleTrackId } : {}),
    ...(subtitlesOff === true ? { subtitlesOff } : {}),
  };
}
