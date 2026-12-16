// How a film opens once its first frame is ready. From the start the O turns rose and opens onto the film: it fills
// rose over the turning lights (600 ms), holds (300 ms), then grows past the window (900 ms).
export interface Opening {
  readonly name: "rose" | "crossfade" | "resume";
  // The first frame holds this long, then the film plays.
  readonly holdMs: number;
  readonly totalMs: number;
}

const openings: Record<Opening["name"], Opening> = {
  // The film holds its first frame until the O has opened.
  rose: { name: "rose", holdMs: 1800, totalMs: 1800 },
  crossfade: { name: "crossfade", holdMs: 0, totalMs: 200 },
  // Mid-film the lights only fade out, with no fill.
  resume: { name: "resume", holdMs: 0, totalMs: 150 },
};

export function openingFor(reducedMotion: boolean, fromTheStart: boolean): Opening {
  if (!fromTheStart) return openings.resume;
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
