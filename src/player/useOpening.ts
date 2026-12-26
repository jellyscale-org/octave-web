import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerStart } from "./engine.ts";
import { isFilmComing } from "./filmClock.ts";
import { openingFor, openingSteps, type Opening, type OpeningStep } from "./opening.ts";

const haveCurrentData = 2;
// How long a start waits for its first frame before asking whether the browser is still fetching it.
const firstFrameWaitMs = 4000;
const fetchingCheckMs = 1000;

// "waiting" until the first frame is ready, then the opening while it runs, then "done".
export type OpeningPhase = "waiting" | Opening | "done";

// Playing a film already at its end would take it back to the beginning, so it stays on its last frame.
function play(video: HTMLVideoElement) {
  if (video.ended) return;
  video.play().catch(() => undefined);
}

// Holds the film on its first frame until the O opens onto it, and only then plays it, so the first playing report comes
// as the picture moves. The film starts once: another playback of one that has opened, as a change of sound brings, only
// fades in, unless the film failed in between. One that waits paused fades in without playing.
// Held, the film is paused whatever the viewer wants, so what they last asked is kept here and told to onHeld: whether
// the film is to wait paused. It is told undefined once the film is let go, and says by itself whether it is paused.
export function useOpening(video: HTMLVideoElement | null, start: PlayerStart | undefined, failed: boolean, onOpened: (resumed: boolean) => void, onHeld?: (waitsPaused: boolean | undefined) => void) {
  const [run, setRun] = useState<{ start: PlayerStart; phase: Opening | "done" }>();
  // The start that began partway through the film, for the bar to say where.
  const [resumed, setResumed] = useState<PlayerStart>();
  const hasOpened = useRef(false);
  const opened = useRef(onOpened);
  opened.current = onOpened;
  const told = useRef(onHeld);
  told.current = onHeld;
  const held = useRef(true);
  const askedPaused = useRef<boolean>(undefined);
  const askPaused = useCallback((paused: boolean) => {
    if (!held.current) return;
    askedPaused.current = paused;
    told.current?.(paused);
  }, []);

  useEffect(() => {
    if (!failed) return;
    hasOpened.current = false;
    askedPaused.current = undefined;
  }, [failed]);

  useEffect(() => {
    held.current = true;
    if (!video || !start) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isStart = !hasOpened.current && !start.paused;
    const opening = openingFor(reducedMotion, isStart);
    // Under a second in reads 0:00, which is the beginning.
    const isResumed = isStart && start.at >= 1;
    if (!hasOpened.current) setResumed(isResumed ? start : undefined);
    const timers: number[] = [];
    const later = (milliseconds: number, then: () => void) => timers.push(window.setTimeout(then, milliseconds));
    const letGo = () => {
      held.current = false;
      askedPaused.current = undefined;
      told.current?.(undefined);
    };
    const finish = () => {
      letGo();
      hasOpened.current = true;
      setRun({ start, phase: "done" });
      opened.current(isResumed);
    };
    const waitsPaused = () => askedPaused.current ?? start.paused;
    // A film the viewer plays while the O opens is theirs: the O still finishes, but never plays it again. A play from
    // before the hold may be told only now, with the film paused.
    const viewerTakes = () => {
      if (!video.paused) letGo();
    };
    const open = () => {
      // A stream arrives at its start before its first picture is told of, and only then goes to a place picked meanwhile.
      if (video.readyState < haveCurrentData || video.seeking || isFilmComing(video)) return;
      stop();
      // Played early, by the viewer or for a browser that wouldn't fetch otherwise: the first frame still holds until
      // the O opens, and then the film plays.
      if (!video.paused) askPaused(false);
      video.pause();
      setRun({ start, phase: opening });
      video.addEventListener("play", viewerTakes);
      const playNow = () => {
        video.removeEventListener("play", viewerTakes);
        if (!waitsPaused()) play(video);
      };
      // The film is said to play a moment after it is played, so the O waits for that: the bar, held while the film
      // is paused, never shows between the two. A browser that refuses the play leaves the film paused at once, and
      // never says it plays; nor does a film the viewer already played, playing or paused since.
      const playAndOpen = () => {
        video.removeEventListener("play", viewerTakes);
        if (!held.current || waitsPaused() || !video.paused) return finish();
        play(video);
        if (video.paused) return finish();
        video.addEventListener("play", finish, { once: true });
      };
      const doing: Record<OpeningStep["does"], () => void> = { play: playNow, opened: finish, "play and open": playAndOpen };
      for (const step of openingSteps(opening, waitsPaused())) later(step.atMs, doing[step.does]);
    };
    function stop() {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.length = 0;
      video?.removeEventListener("play", viewerTakes);
      video?.removeEventListener("play", finish);
      video?.removeEventListener("loadeddata", open);
      video?.removeEventListener("seeked", open);
    }

    video.addEventListener("loadeddata", open);
    video.addEventListener("seeked", open);
    // A browser that has stopped fetching with no frame in (an iPhone may, unverified) shows none until the film
    // plays, so it plays then, and opens once the frame comes. One still fetching keeps waiting; the watchdog ends a
    // start that never comes.
    const playIfIdle = () => {
      if (video.networkState === video.NETWORK_LOADING) return later(fetchingCheckMs, playIfIdle);
      if (!waitsPaused()) return play(video);
      stop();
      finish();
    };
    later(firstFrameWaitMs, playIfIdle);
    open();
    return stop;
  }, [video, start, askPaused]);

  const phase: OpeningPhase = !start || run?.start !== start ? "waiting" : run.phase;
  return { phase, resumed, askPaused };
}
