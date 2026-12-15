import { useEffect, useRef, useState } from "react";
import type { PlayerStart } from "./engine.ts";
import { filmStartOf, openingFor, openingSteps, type Opening } from "./opening.ts";

const filmStart = filmStartOf(import.meta.env.VITE_FILM_START);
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
    const opening = openingFor(filmStart, reducedMotion, start.at === 0 && !start.paused);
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
    const hold = () => video.removeEventListener("play", viewerPlayed);
    const open = () => {
      if (video.readyState < haveCurrentData || video.seeking) return;
      stop();
      // Played early by a browser that wouldn't fetch otherwise: the first frame still holds until the O opens.
      video.pause();
      setRun({ start, phase: opening });
      const playNow = () => {
        hold();
        play(video);
      };
      for (const step of openingSteps(opening, start.paused)) later(step.atMs, step.does === "play" ? playNow : finish);
    };
    function stop() {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.length = 0;
      hold();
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
