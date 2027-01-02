import { useCallback, useEffect, useRef, useState } from "react";
import { noTracks, startEngine, type Engine, type MovedSubtitle, type PlayerSource, type PlayerStart, type Tracks } from "./engine.ts";
import { filmTime } from "./filmClock.ts";
import { guardNavigation, mediaScope } from "./linkGuard.ts";
import { offlineStop, stopCause, type Bound, type Stop } from "./watchdog.ts";

export interface EngineHandle {
  readonly tracks: Tracks;
  readonly failed: boolean;
  // Which bound the player gave up at, and what it knew of why, or a failure with the device offline; none for any other.
  readonly stop: Stop | undefined;
  // Where this source started, once the engine has it and until it fails; the film waits there until the opening
  // plays it.
  readonly started: PlayerStart | undefined;
  // Playback that passed a bound stops where it is.
  stall(bound: Bound): void;
  retry(): void;
  chooseAudio(id: string): void;
  chooseSubtitles(id: string | undefined): void;
  fetching(): boolean;
}

// Told of a media element's error first, or of a bound the player gave up at, with the stop if there is one, and of
// which source by its link; true when it handles the failure itself, so the player shows none.
export type ErrorTaker = (link: string, code: number | undefined, stop?: Stop) => boolean;

const fromTheStart: PlayerStart = { at: 0, paused: false };

// What failed or is late belongs to the subtitle it was said of, never to one that has taken its place since.
function tracksWith(tracks: Tracks, upToDate: boolean): Tracks {
  return upToDate ? tracks : { ...tracks, notLoaded: undefined, late: undefined, readySubtitleId: undefined };
}

// Starts the engine for the source where the source says, holds the navigation guard while it runs, and starts
// again on retry from where it was. A new source clears an earlier failure. It never plays: the opening does, once
// the first frame has shown (useOpening). A subtitle the film moved to takes the place of the source's own, on a retry
// too.
export function useEngine(video: HTMLVideoElement | null, source: PlayerSource, takeError?: ErrorTaker, moved?: MovedSubtitle): EngineHandle {
  const [reported, setReported] = useState<{ source: PlayerSource; attempt: number; moved?: MovedSubtitle; tracks: Tracks }>();
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{ source: PlayerSource; attempt: number; stop?: Stop }>();
  const [ready, setReady] = useState<{ source: PlayerSource; attempt: number; start: PlayerStart }>();
  // Stopped by any failure, the caller's own included: nothing may play this attempt again.
  const [stopped, setStopped] = useState<{ source: PlayerSource; attempt: number }>();
  const engine = useRef<Engine | undefined>(undefined);
  const startup = useRef<AbortController | undefined>(undefined);
  const retried = useRef<{ source: PlayerSource; start: PlayerStart }>(undefined);
  // The subtitle the engine has been told to carry on with.
  const carried = useRef<MovedSubtitle>(undefined);
  const errorTaker = useRef(takeError);
  errorTaker.current = takeError;
  const failed = failure?.source === source && failure.attempt === attempt;
  // Only the tracks a source reported itself: another source's are never shown with it, as a new one starts before it
  // has said anything.
  const current = reported?.source === source && reported.attempt === attempt ? reported : undefined;
  const tracks = current ? tracksWith(current.tracks, current.moved === moved) : noTracks;
  const halted = stopped?.source === source && stopped.attempt === attempt;
  const started = ready?.source === source && ready.attempt === attempt && !halted ? ready.start : undefined;

  useEffect(() => {
    if (!video) return;
    let canceled = false;
    const controller = new AbortController();
    startup.current = controller;
    carried.current = undefined;
    const scope = mediaScope(source.link);
    const unguard = scope ? guardNavigation(scope) : () => undefined;
    const start = retried.current?.source === source ? retried.current.start : source.start ?? fromTheStart;
    const listener = {
      tracks: (next: Tracks) => {
        if (!canceled) setReported({ source, attempt, moved: carried.current, tracks: next });
      },
      failed: (code?: number) => {
        if (canceled) return;
        const stop = offlineStop(navigator.onLine);
        controller.abort();
        video.pause();
        setStopped({ source, attempt });
        if (errorTaker.current?.(source.link, code, stop)) return;
        setFailure({ source, attempt, stop });
      },
    };
    startEngine(video, source, start.at, listener, controller.signal).then(
      (running) => {
        if (canceled || controller.signal.aborted) return running.destroy();
        engine.current = running;
        // A copy, so each start is its own, even for sources that share the default.
        setReady({ source, attempt, start: { ...start } });
      },
      () => {
        listener.failed();
      },
    );
    return () => {
      canceled = true;
      controller.abort();
      if (startup.current === controller) startup.current = undefined;
      engine.current?.destroy();
      engine.current = undefined;
      unguard();
    };
  }, [video, source, attempt]);

  useEffect(() => {
    if (!started || !moved) return;
    carried.current = moved;
    engine.current?.carryOn(moved);
  }, [started, moved]);

  // Playback that stopped moving fails as a media error does, so a caller that reports on it ends that too. What the
  // player knows of why is read now, as it gives up.
  const stall = useCallback((bound: Bound) => {
    const stop = { bound, cause: stopCause(navigator.onLine, engine.current?.notReady?.() ?? false) };
    startup.current?.abort();
    video?.pause();
    setStopped({ source, attempt });
    if (errorTaker.current?.(source.link, undefined, stop)) return;
    setFailure({ source, attempt, stop });
  }, [video, source, attempt]);

  const retry = useCallback(() => {
    retried.current = { source, start: { at: video ? filmTime(video) : 0, paused: false } };
    setReported(undefined);
    setAttempt((count) => count + 1);
  }, [video, source]);

  return {
    tracks,
    failed,
    stop: failed ? failure?.stop : undefined,
    started,
    stall,
    retry,
    chooseAudio: (id) => engine.current?.chooseAudio(id),
    chooseSubtitles: (id) => engine.current?.chooseSubtitles(id),
    fetching: () => engine.current?.fetching?.() ?? false,
  };
}
