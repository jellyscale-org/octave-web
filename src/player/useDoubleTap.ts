import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { pictureBox, tapSide, type Side } from "./doubleTap.ts";
import { filmTime } from "./filmClock.ts";
import { phoneScreen } from "./sideways.ts";

// How long a tap on a side waits for a second one.
const secondTapMs = 250;
const shownMs = 1500;
const fadeMs = 150;
// A film not back this soon after a skip shows the arrow as its loader.
const loadingAfterMs = 300;

export interface SkipShown {
  readonly side: Side;
  readonly seconds: number;
  // Counts the skips, so each one turns the arrow anew.
  readonly presses: number;
}

interface Player {
  readonly skip: (direction: 1 | -1) => void;
  readonly toggleBar: () => void;
  readonly barShown: boolean;
  // The film is still opening, behind the opening's own loader.
  readonly opening: boolean;
}

function subscribeToPhone(change: () => void): () => void {
  const query = window.matchMedia(phoneScreen);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

export function usePhone(): boolean {
  return useSyncExternalStore(subscribeToPhone, () => window.matchMedia(phoneScreen).matches);
}

// Says whether the film is still on its way back after the latest skip, from 300 ms after it.
function useSlowSkip(video: HTMLVideoElement | null, presses: number | undefined): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!video || presses === undefined) return;
    const loading = () => video.seeking || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
    const timer = window.setTimeout(() => setSlow(loading()), loadingAfterMs);
    const back = () => {
      if (!loading()) setSlow(false);
    };
    video.addEventListener("seeked", back);
    video.addEventListener("canplay", back);
    return () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", back);
      video.removeEventListener("canplay", back);
      setSlow(false);
    };
  }, [video, presses]);
  return slow;
}

// Taps on a phone's picture: two on a side skip that way, each further one once more; one alone shows or hides the
// bar, on a side only once no second has come.
export function useDoubleTap(video: HTMLVideoElement | null, player: Player) {
  const [shown, setShown] = useState<SkipShown>();
  const [expired, setExpired] = useState(false);
  // The loading arrow is rose until the turn it is on when the film comes back has ended.
  const [turningRose, setTurningRose] = useState(false);
  // The skip whose loading the bar's loader took over: its arrow does not come back.
  const [handedOver, setHandedOver] = useState<number>();
  const waiting = useRef<{ side: Side; timer: number; toggle: () => void }>(undefined);
  const slow = useSlowSkip(video, shown?.presses);
  const taken = shown !== undefined && (handedOver === shown.presses || (slow && player.barShown));
  const arrow = taken ? undefined : shown;

  useEffect(() => {
    if (slow) setTurningRose(true);
  }, [slow]);
  useEffect(() => {
    if (!taken) return;
    setHandedOver(shown?.presses);
    setTurningRose(false);
  }, [taken, shown?.presses]);

  useEffect(() => () => window.clearTimeout(waiting.current?.timer), []);

  useEffect(() => {
    if (shown === undefined) return;
    setExpired(false);
    const timer = window.setTimeout(() => setExpired(true), shownMs);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const fading = expired && !slow && !turningRose;
  useEffect(() => {
    if (!fading) return;
    const timer = window.setTimeout(() => setShown(undefined), fadeMs);
    return () => window.clearTimeout(timer);
  }, [fading]);

  // The distance really moved, which the film's start and end cut short.
  function skipOnce(element: HTMLVideoElement, side: Side) {
    const from = filmTime(element);
    player.skip(side === "back" ? -1 : 1);
    if (player.opening) return;
    const moved = Math.round(Math.abs(filmTime(element) - from));
    setShown((before) => {
      const adds = before?.side === side && !fading && !taken;
      return { side, seconds: moved + (adds ? before.seconds : 0), presses: (before?.presses ?? 0) + 1 };
    });
  }

  // Ends a wait for a second tap, giving the one that was waiting.
  function stopWaiting() {
    const before = waiting.current;
    window.clearTimeout(before?.timer);
    waiting.current = undefined;
    return before;
  }

  function tap(clientX: number, clientY: number) {
    if (!video) return;
    const element = video.getBoundingClientRect();
    const picture = pictureBox(element, { width: video.videoWidth, height: video.videoHeight });
    const side = tapSide(picture, clientX - element.left, clientY - element.top);
    const first = stopWaiting();
    // A first tap that no second one followed on its side was a single tap.
    if (first !== undefined && first.side !== side) first.toggle();
    if (side === undefined) return player.toggleBar();
    if (first?.side === side || (arrow?.side === side && !fading)) return skipOnce(video, side);
    // A single tap does what it meant when it was made, though the bar may hide itself during the wait.
    const toggle = player.toggleBar;
    const timer = window.setTimeout(() => {
      waiting.current = undefined;
      toggle();
    }, secondTapMs);
    waiting.current = { side, timer, toggle };
  }

  return {
    tap,
    arrow,
    fading,
    slow,
    loading: slow || turningRose,
    // The bar's loader has this skip.
    taken,
    turnEnded: () => {
      if (!slow) setTurningRose(false);
    },
  };
}
