import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { notePicture, pictureAnswerTime, pictureFailed, watchPictures } from "../data/failedPictures.ts";
import { useSizedPicture } from "./useSizedPicture.ts";
import { currentPoster, posterOutcome, retryWait, type PosterOutcome, type Replacement } from "../data/posters.ts";

// What a picture's slot shows: the picture at a link, sized to the slot by useSizedPicture, the plain tone while it waits to be asked for again, or no picture.
export type PictureSource =
  | { status: "showing"; address: string; attempt: number }
  | { status: "waiting" }
  | { status: "none" };

// What stands in the slot for its picture, a type card or behind a title its poster: "shown" while the picture has
// failed or is taking too long, and "leaving" once it came after all and takes its place back.
export type StandIn = "shown" | "leaving" | undefined;

export interface Loading {
  given: string | undefined;
  address: string | undefined;
  // Every try counts, a new link included; after the last the slot keeps its plain tone.
  attempt: number;
  // Asking the server why the picture didn't load, then resting before trying it again.
  phase: "loading" | "asking" | "resting";
  standIn?: StandIn;
}

export const tries = 8;

function start(given: string | undefined, replacement: Replacement): Loading {
  return { given, address: currentPoster(given, replacement), attempt: 0, phase: "loading", standIn: pictureFailed(given) ? "shown" : undefined };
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

// Whether the picture at a link the server gave has failed, as any slot found.
export function usePictureFailed(given: string | undefined): boolean {
  return useSyncExternalStore(watchPictures, () => pictureFailed(given));
}

// A picture that fails to load asks the server why: too busy is tried again later, and a link gone stale is
// replaced by the title's current one. Only a server's pictures fail; the sample's are part of the app.
export function usePictureSource(
  titleId: string,
  given: string | undefined,
  replacement: Replacement,
  image: RefObject<HTMLImageElement | null>,
): { source: PictureSource; standIn: StandIn; onError: () => void; onLoad: () => void } {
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

  const drawn = phase === "loading" && address !== undefined ? `${address} ${attempt}` : undefined;
  const { fallBack } = useSizedPicture(drawn === undefined ? undefined : address, drawn, image);

  // A picture far down the page isn't asked for yet, so its time starts when it comes into view.
  useEffect(() => {
    const picture = image.current;
    if (phase !== "loading" || !picture) return undefined;
    let timer: number | undefined;
    const giveUp = () => {
      if (picture.naturalWidth > 0) return;
      setLoading((before) => ({ ...before, standIn: "shown" }));
      notePicture(given, true);
    };
    const view = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      view.disconnect();
      timer = window.setTimeout(giveUp, pictureAnswerTime);
    });
    view.observe(picture);
    return () => {
      view.disconnect();
      window.clearTimeout(timer);
    };
  }, [image, given, address, attempt, phase]);

  const onLoad = () => {
    setLoading((before) => (before.standIn ? { ...before, standIn: "leaving" } : before));
    notePicture(given, false);
  };
  const onError = () => {
    if (address === undefined || fallBack()) return;
    setLoading((before) => ({ ...before, phase: "asking", standIn: "shown" }));
    notePicture(given, true);
    void posterOutcome(titleId, address, replacement).then((outcome) => setLoading((before) => afterOutcome(before, address, outcome)));
  };

  const slot = { standIn: current.standIn, onError, onLoad };
  if (address === undefined) return { ...slot, source: { status: "none" }, standIn: "shown" };
  if (phase !== "loading") return { ...slot, source: { status: "waiting" } };
  return { ...slot, source: { status: "showing", address, attempt } };
}
