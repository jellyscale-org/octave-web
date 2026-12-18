import { useEffect } from "react";
import { stylesMoveCaptions } from "./cuesAbove.ts";

// The page's styles lift subtitles by moving the box they are drawn in, and that carries a line the file puts at the
// top up with it and off the screen. While such a line shows, the player notes it, and the lift is left off so the
// browser draws every line where the file asks.

// A line number counts from the top when it is not negative; without snapping to lines, it is a share of the picture's
// height from the top. A line the file leaves to the browser rests at the foot.
// shortcut: a large positive line number reads as top though it may fall low on the picture; no file seen sets one.
function sitsAtTop(cue: VTTCue): boolean {
  if (cue.line === "auto") return false;
  if (cue.snapToLines) return cue.line >= 0;
  return cue.line < 50;
}

function activeCues(video: HTMLVideoElement): VTTCue[] {
  return [...video.textTracks]
    .filter((track) => track.mode === "showing")
    .flatMap((track) => [...(track.activeCues ?? [])])
    .filter((cue) => cue instanceof VTTCue);
}

// Notes on `player` whether a line at the top shows; returns what stops noting it.
function noteTopCues(player: HTMLElement, video: HTMLVideoElement): () => void {
  const note = () => player.toggleAttribute("data-cues-at-top", activeCues(video).some(sitsAtTop));
  // Lines arrive as a stream plays and a choice changes the showing track, so each change notes them again.
  const watch = (track: TextTrack) => track.addEventListener("cuechange", note);
  const onAdd = (event: TrackEvent) => {
    if (event.track) watch(event.track as TextTrack);
    note();
  };
  [...video.textTracks].forEach(watch);
  video.textTracks.addEventListener("change", note);
  video.textTracks.addEventListener("addtrack", onAdd);
  note();
  return () => {
    [...video.textTracks].forEach((track) => track.removeEventListener("cuechange", note));
    video.textTracks.removeEventListener("change", note);
    video.textTracks.removeEventListener("addtrack", onAdd);
    player.removeAttribute("data-cues-at-top");
  };
}

export function useTopCues(player: HTMLElement | null, video: HTMLVideoElement | null) {
  useEffect(() => {
    if (!player || !video || !stylesMoveCaptions()) return;
    return noteTopCues(player, video);
  }, [player, video]);
}
