// How a film opens once its first frame is ready. S3 opens the film through the O: the lights fade as the O fills
// (150 ms), Play lands in its counter (250 ms), then the O grows past the window (400 ms). S2 is the fallback: the
// light draws Play (300 ms), Play fills (100 ms), then the O and Play fade into the film (250 ms).
export type FilmStart = "s3" | "s2";

export interface Opening {
  readonly name: FilmStart | "crossfade" | "resume";
  // The first frame holds this long, then the film plays: when the O begins to open.
  readonly holdMs: number;
  readonly totalMs: number;
}

const openings: Record<Opening["name"], Opening> = {
  s3: { name: "s3", holdMs: 400, totalMs: 800 },
  s2: { name: "s2", holdMs: 400, totalMs: 650 },
  crossfade: { name: "crossfade", holdMs: 0, totalMs: 200 },
  // Mid-film the lights only fade out, with no Play.
  resume: { name: "resume", holdMs: 0, totalMs: 150 },
};

export function filmStartOf(setting: string | undefined): FilmStart {
  return setting === "s2" ? "s2" : "s3";
}

export function openingFor(start: FilmStart, reducedMotion: boolean, fromTheStart: boolean): Opening {
  if (!fromTheStart) return openings.resume;
  if (reducedMotion) return openings.crossfade;
  return openings[start];
}

// What happens once the first frame is in, each so long after: the film plays as the O begins to open, unless the
// start waits paused, and the O has opened by the opening's end.
export interface OpeningStep {
  readonly atMs: number;
  readonly does: "play" | "opened";
}

export function openingSteps(opening: Opening, paused: boolean): OpeningStep[] {
  const opened: OpeningStep = { atMs: opening.totalMs, does: "opened" };
  if (paused) return [opened];
  return [{ atMs: opening.holdMs, does: "play" }, opened];
}
