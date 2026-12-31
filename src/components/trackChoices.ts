import { useEffect, useState } from "react";
import type { NamedTrack } from "../data/titleDetails.ts";

// The track that will play: the one chosen, else the file's default, else the first.
export function chosenTrack(tracks: readonly NamedTrack[], chosen: string | undefined): NamedTrack | undefined {
  return tracks.find((named) => named.track.id === chosen) ?? tracks.find((named) => named.track.default) ?? tracks[0];
}

// Whether the display shows HDR: only then is a version named by it.
export function useDisplayShowsHdr(): boolean {
  const query = "(dynamic-range: high)";
  const [shows, setShows] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setShows(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return shows;
}
