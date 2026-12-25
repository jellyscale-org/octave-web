// How a film opens once its first frame is ready. As a film starts, wherever in it that is, the O turns rose and opens
// onto it: it fills rose over the turning lights (600 ms), holds (300 ms), then grows past the window (900 ms).
export interface Opening {
  readonly name: "rose" | "crossfade" | "fade";
  // The first frame holds this long, then the film plays.
  readonly holdMs: number;
  readonly totalMs: number;
}

const openings: Record<Opening["name"], Opening> = {
  // The film holds its first frame until the O has opened.
  rose: { name: "rose", holdMs: 1800, totalMs: 1800 },
  crossfade: { name: "crossfade", holdMs: 0, totalMs: 200 },
  // A film already open, or back where it was paused, isn't starting: the lights only fade out, with no fill.
  fade: { name: "fade", holdMs: 0, totalMs: 150 },
};

export function openingFor(reducedMotion: boolean, isStart: boolean): Opening {
  if (!isStart) return openings.fade;
  if (reducedMotion) return openings.crossfade;
  return openings.rose;
}

// What happens once the first frame is in, each so long after: the film plays once it has held, unless the start
// waits paused, and the O has opened by the opening's end. A film that holds to the end plays as the O goes.
export interface OpeningStep {
  readonly atMs: number;
  readonly does: "play" | "opened" | "play and open";
}

export function openingSteps(opening: Opening, paused: boolean): OpeningStep[] {
  const opened: OpeningStep = { atMs: opening.totalMs, does: "opened" };
  if (paused) return [opened];
  if (opening.holdMs === opening.totalMs) return [{ atMs: opening.totalMs, does: "play and open" }];
  return [{ atMs: opening.holdMs, does: "play" }, opened];
}
