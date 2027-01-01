import { useEffect, useState } from "react";
import { keepPick, loadKeptPicks } from "../data/keptPicks.ts";
import { minimumCap, playabilityHere } from "../data/playability.ts";
import { loadPreferences } from "../data/preferences.ts";
import { endPlayback, playbackDelivery, playLanguages, reportPlayback, serverAnswers, startPlayback } from "../data/playbacks.ts";
import { deviceStatement, displayShowsHdr } from "./deviceStatement.ts";
import { mediaSourcePlays } from "./engine.ts";
import { failedHere } from "./failedHere.ts";
import { mediaScope } from "./linkGuard.ts";
import { fetchMediaText, linkAnswers, withTimeout } from "./mediaFetch.ts";
import { createSession, type PlaybackServer, type PlaybackTarget, type SessionState, type SubtitleOutcome } from "./playbackSession.ts";
import type { ErrorTaker } from "./useEngine.ts";
import { offlineStop } from "./watchdog.ts";

// How long a picked subtitle's WebVTT holds back its Play. The new Play's player waits out the rest.
const subtitleHoldMs = 2_000;

const server: PlaybackServer = {
  start: startPlayback,
  report: reportPlayback,
  end: endPlayback,
  delivery: playbackDelivery,
  answers: serverAnswers,
  statement: deviceStatement,
  typePlays: mediaSourcePlays,
  languages: playLanguages,
  keptPicks: loadKeptPicks,
  keepPick,
  savedLimit: () => loadPreferences().pictureLimit ?? null,
  limitFacts: async (titleId, device, signal) => {
    const [playability, minimum] = await Promise.all([playabilityHere(titleId, device, signal), minimumCap(signal)]);
    return playability && { playability, minimum, showsHdr: displayShowsHdr() };
  },
  linkAnswers: async (link, kind) => {
    const scope = mediaScope(link);
    return scope ? linkAnswers(scope, kind === "stream" ? "GET" : "HEAD") : false;
  },
  subtitleText: async (mediaLink, link, signal) => {
    const scope = mediaScope(mediaLink);
    if (!scope) return undefined;
    const pending = withTimeout(signal, subtitleHoldMs);
    try {
      return await fetchMediaText(scope, link, pending.signal).catch(() => undefined);
    } finally {
      pending.stop();
    }
  },
};

// Set before anything else hears the page go (a capturing listener on window runs first), so a player taken away as
// the page goes knows it can't wait for the server.
let pageLeaving = false;
window.addEventListener("pagehide", () => (pageLeaving = true), { capture: true });
window.addEventListener("pageshow", () => (pageLeaving = false), { capture: true });

export interface PlaybackHandle {
  state: SessionState;
  retry: () => void;
  limitChanged: () => void;
  playWithoutLimit: () => void;
  chooseAudio: (trackId: string) => void;
  chooseSubtitles: (trackId: string, thisPlayOnly?: boolean) => Promise<SubtitleOutcome>;
  clearSubtitlePick: (thisPlayOnly?: boolean) => void;
  filmHeld: (waitsPaused: boolean | undefined) => void;
  // Takes every media error, so the session decides what the viewer sees.
  takeError: ErrorTaker;
}

// A Play or a film that failed with the device offline, read as it fails: the connection was lost, whatever else failed.
function withOffline(next: SessionState): SessionState {
  if (next.status !== "failed" || next.stop) return next;
  return { status: "failed", stop: offlineStop(navigator.onLine) };
}

// Plays one title from the server for as long as the component is there, and ends its playback when it goes.
// Leaving the page takes the player away (the sign-in gate hides the page), so that ends it too;
// coming back from the browser's history draws the player afresh, waiting paused where it was.
export function usePlayback(target: PlaybackTarget, video: HTMLVideoElement | null): PlaybackHandle {
  const [state, setState] = useState<SessionState>({ status: "starting" });
  const [session] = useState(() => createSession(target, server, (next) => setState(withOffline(next)), failedHere, window.location.origin));

  useEffect(() => {
    session.open();
    return () => session.close(pageLeaving);
  }, [session]);

  useEffect(() => session.attach(video), [session, video]);

  useEffect(() => {
    const onVisibility = () => session.visibilityChanged(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [session]);

  return {
    state,
    retry: () => session.retry(false),
    limitChanged: session.limitChanged,
    playWithoutLimit: session.playWithoutLimit,
    chooseAudio: session.chooseAudio,
    chooseSubtitles: session.chooseSubtitles,
    clearSubtitlePick: session.clearSubtitlePick,
    filmHeld: session.filmHeld,
    takeError: (link, code, stop) => {
      void session.videoFailed(code, stop, link);
      return true;
    },
  };
}
