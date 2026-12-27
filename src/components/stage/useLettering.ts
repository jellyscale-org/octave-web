import { useLayoutEffect, useState, type RefObject } from "react";
import type { PictureSource } from "../usePictureSource.ts";

// How a stage stands with a picture whose own art shows the title:
// "quiet": it is on its way, and the title's place is empty for a moment, so a quick one never flashes the title;
// "printed": it is taking longer, so the title is printed in that place;
// "shown": it came, and takes over from whatever stood there;
// "held": the browser had it already, so it is there from the first frame;
// "failed": it is not coming as things stand, and the title stays printed.
export type Lettering = "quiet" | "printed" | "shown" | "held" | "failed";

// The longest the title's place stays empty.
const quietTime = 300;

interface Arrival {
  address: string | undefined;
  waited: boolean;
  loaded: "shown" | "held" | undefined;
}

// When a stage that is leaving began to wait. The stage drawn in its place, in the same update, goes on from there.
let leaving: { address: string; since: number } | undefined;

function letteringOf(arrival: Arrival, source: PictureSource): Lettering {
  if (source.status !== "showing" || source.address !== arrival.address) return "failed";
  if (arrival.loaded) return arrival.loaded;
  return arrival.waited || source.attempt > 0 ? "printed" : "quiet";
}

// `address` is the picture that shows the title, and undefined for any other picture, whose title is always printed.
export function useLettering(address: string | undefined, source: PictureSource, image: RefObject<HTMLImageElement | null>) {
  const start: Arrival = { address, waited: false, loaded: undefined };
  const [arrival, setArrival] = useState(start);
  const current = arrival.address === address ? arrival : start;
  if (current !== arrival) setArrival(current);

  useLayoutEffect(() => {
    if (address === undefined) return undefined;
    if (image.current?.complete && image.current.naturalWidth > 0) {
      setArrival({ address, waited: false, loaded: "held" });
      return undefined;
    }
    const since = leaving?.address === address ? leaving.since : performance.now();
    const print = () => setArrival((before) => ({ ...before, waited: true }));
    const left = since + quietTime - performance.now();
    if (left <= 0) print();
    const timer = window.setTimeout(print, left);
    return () => {
      window.clearTimeout(timer);
      leaving = { address, since };
      queueMicrotask(() => {
        leaving = undefined;
      });
    };
  }, [address, image]);

  const onLoaded = (loaded: string) => {
    setArrival((before) => (before.address === loaded && !before.loaded ? { ...before, loaded: "shown" } : before));
  };
  return { lettering: address === undefined ? undefined : letteringOf(current, source), onLoaded };
}
