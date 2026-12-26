import { useEffect, useState } from "react";
import { currentPoster, posterOutcome, retryWait, type PosterOutcome, type Replacement } from "../data/posters.ts";

// What a picture's slot shows: the picture, the plain tone while it waits to be asked for again, or no picture.
export type PictureSource =
  | { status: "showing"; address: string; attempt: number }
  | { status: "waiting" }
  | { status: "none" };

export interface Loading {
  given: string | undefined;
  address: string | undefined;
  // Every try counts, a new link included; after the last the slot keeps its plain tone.
  attempt: number;
  // Asking the server why the picture didn't load, then resting before trying it again.
  phase: "loading" | "asking" | "resting";
}

export const tries = 8;

function start(given: string | undefined, replacement: Replacement): Loading {
  return { given, address: currentPoster(given, replacement), attempt: 0, phase: "loading" };
}

// What the slot does with the server's answer about the link it tried.
export function afterOutcome(before: Loading, tried: string, outcome: PosterOutcome): Loading {
  // The slot has moved on to another link since.
  if (before.address !== tried) return before;
  if (outcome.kind === "none") return { ...before, address: undefined, phase: "loading" };
  if (outcome.kind === "retry") return { ...before, phase: "resting" };
  const attempt = before.attempt + 1;
  // A first new link is tried at once; a server that keeps giving new ones is waited for like any retry.
  const phase = before.attempt === 0 ? "loading" : "resting";
  return { ...before, address: outcome.address, attempt, phase: attempt >= tries ? "resting" : phase };
}

// A picture that fails to load asks the server why: too busy is tried again later, and a link gone stale is
// replaced by the title's current one. Only a server's pictures fail; the sample's are part of the app.
export function usePictureSource(
  titleId: string,
  given: string | undefined,
  replacement: Replacement = "poster",
): { source: PictureSource; onError: () => void } {
  const [loading, setLoading] = useState(() => start(given, replacement));
  // A new link from the server starts over.
  const current = loading.given === given ? loading : start(given, replacement);
  if (current !== loading) setLoading(current);

  const { address, attempt, phase } = current;
  useEffect(() => {
    if (phase !== "resting" || attempt >= tries) return undefined;
    const timer = window.setTimeout(() => {
      setLoading((before) => ({ ...before, attempt: before.attempt + 1, phase: "loading" }));
    }, retryWait(attempt));
    return () => window.clearTimeout(timer);
  }, [phase, attempt]);

  const onError = () => {
    if (address === undefined) return;
    setLoading((before) => ({ ...before, phase: "asking" }));
    void posterOutcome(titleId, address, replacement).then((outcome) => setLoading((before) => afterOutcome(before, address, outcome)));
  };

  if (address === undefined) return { source: { status: "none" }, onError };
  if (phase !== "loading") return { source: { status: "waiting" }, onError };
  return { source: { status: "showing", address, attempt }, onError };
}
