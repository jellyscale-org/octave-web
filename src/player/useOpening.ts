import { useEffect, useRef, useState } from "react";
import type { PlayerStart } from "./engine.ts";
import { openingFor, openingSteps, type Opening, type OpeningStep } from "./opening.ts";

const haveCurrentData = 2;
// How long a start waits for its first frame before asking whether the browser is still fetching it.
const firstFrameWaitMs = 4000;
const fetchingCheckMs = 1000;

// "waiting" until the first frame is ready, then the opening while it runs, then "done".
export type OpeningPhase = "waiting" | Opening | "done";

function play(video: HTMLVideoElement) {
  video.play().catch(() => undefined);
}

// Holds each start of the film on its first frame until the O opens onto it, and only then plays it, so the first
// playing report comes as the picture moves. A start that asks to wait paused opens without playing. If the viewer
// plays first, the film is theirs and the opening gives way.
export function useOpening(video: HTMLVideoElement | null, start: PlayerStart | undefined, onOpened: () => void): OpeningPhase {
  const [run, setRun] = useState<{ start: PlayerStart; phase: Opening | "done" }>();
  const opened = useRef(onOpened);
  opened.current = onOpened;

  useEffect(() => {
    if (!video || !start) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const opening = openingFor(reducedMotion, start.at === 0 && !start.paused);
    const timers: number[] = [];
    const later = (milliseconds: number, then: () => void) => timers.push(window.setTimeout(then, milliseconds));
    const finish = () => {
      setRun({ start, phase: "done" });
      opened.current();
    };
    const viewerPlayed = () => {
      stop();
      finish();
    };
    // A film the viewer plays while the O opens is theirs: the O still finishes, but never plays it again.
    let viewerTook = false;
    const viewerTakes = () => {
      viewerTook = true;
    };
    const hold = () => {
      video.removeEventListener("play", viewerPlayed);
      video.removeEventListener("play", viewerTakes);
    };
    const open = () => {
      if (video.readyState < haveCurrentData || video.seeking) return;
      stop();
      // Played early by a browser that wouldn't fetch otherwise: the first frame still holds until the O opens.
      video.pause();
      setRun({ start, phase: opening });
      video.addEventListener("play", viewerTakes);
      const playNow = () => {
        hold();
        play(video);
      };
      // The film is said to play a moment after it is played, so the O waits for that: the bar, held while the film
      // is paused, never shows between the two. A browser that refuses the play leaves the film paused at once, and
      // never says it plays; nor does a film the viewer already played, playing or paused since.
      const playAndOpen = () => {
        hold();
        if (viewerTook || !video.paused) return finish();
        play(video);
        if (video.paused) return finish();
        video.addEventListener("play", finish, { once: true });
      };
      const doing: Record<OpeningStep["does"], () => void> = { play: playNow, opened: finish, "play and open": playAndOpen };
      for (const step of openingSteps(opening, start.paused)) later(step.atMs, doing[step.does]);
    };
    function stop() {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.length = 0;
      hold();
      video?.removeEventListener("play", finish);
      video?.removeEventListener("loadeddata", open);
      video?.removeEventListener("seeked", open);
    }

    video.addEventListener("play", viewerPlayed);
    video.addEventListener("loadeddata", open);
    video.addEventListener("seeked", open);
    // A browser that has stopped fetching with no frame in (an iPhone may, unverified) shows none until the film
    // plays, so it plays then, and opens once the frame comes. One still fetching keeps waiting; the watchdog ends a
    // start that never comes.
    const playIfIdle = () => {
      if (video.networkState === video.NETWORK_LOADING) return later(fetchingCheckMs, playIfIdle);
      hold();
      if (start.paused) return viewerPlayed();
      play(video);
    };
    later(firstFrameWaitMs, playIfIdle);
    open();
    return stop;
  }, [video, start]);

  if (!start || run?.start !== start) return "waiting";
  return run.phase;
}
