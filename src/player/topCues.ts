import { useEffect } from "react";
import { stylesMoveCaptions } from "./cuesAbove.ts";

// The page's styles lift subtitles by moving the box they are drawn in (player.css), and that carries a line the
// subtitle file puts at the top up with it and off the screen. Each line showing at the top is therefore placed from
// here: its top edge goes where the file asks, counted from the picture's top edge, and lower while the top band
// would cover it. The lift is dropped while one shows, so the lines at the foot reach their raised place at once and
// these keep pace with it.

interface Placement {
  readonly snapToLines: boolean;
  readonly line: VTTCue["line"];
  readonly lineAlign: LineAlignSetting;
}

// A line number counts from the top when it is not negative; without snapping to lines, a line is a share of the
// picture's height from the top. A line the file leaves to the browser rests at the foot.
// shortcut: a large positive line number reads as top though it may fall low on the picture; no file seen sets one.
function sitsAtTop(placement: Placement): boolean {
  if (placement.line === "auto") return false;
  if (placement.snapToLines) return placement.line >= 0;
  return placement.line < 50;
}

// The height of one line of a cue, which Chrome draws at the viewer's caption size; this is its size by default (a
// twentieth of the video's shorter side, at the font's normal line spacing), so a line number past 0 is placed by
// this estimate and sits off by that number times the difference where the viewer has changed the size.
function lineStep(video: HTMLVideoElement): number {
  const { width, height } = video.getBoundingClientRect();
  return Math.min(width, height) * 0.05 * 1.33;
}

function pixels(style: CSSStyleDeclaration, name: string): number {
  return parseFloat(style.getPropertyValue(name)) || 0;
}

function activeCues(video: HTMLVideoElement): VTTCue[] {
  return [...video.textTracks]
    .filter((track) => track.mode === "showing")
    .flatMap((track) => [...(track.activeCues ?? [])])
    .filter((cue) => cue instanceof VTTCue);
}

function placementOf(cue: VTTCue): Placement {
  return { snapToLines: cue.snapToLines, line: cue.line, lineAlign: cue.lineAlign };
}

function restore(cue: VTTCue, placement: Placement) {
  cue.snapToLines = placement.snapToLines;
  cue.line = placement.line;
  cue.lineAlign = placement.lineAlign;
}

// Places the lines showing at the top and notes on `player` whether any does; returns what puts them back.
function holdTopCues(player: HTMLElement, video: HTMLVideoElement): () => void {
  const kept = new Map<VTTCue, Placement>();
  const place = () => {
    const high = video.getBoundingClientRect().height;
    if (high <= 0) return;
    const style = getComputedStyle(player);
    const margin = pixels(style, "--picture-margin");
    const start = pixels(style, "--foot-lift") + margin + pixels(style, "--top-drop");
    const now = new Set<VTTCue>();
    const step = lineStep(video);
    let below = 0;
    for (const cue of activeCues(video)) {
      const original = kept.get(cue) ?? placementOf(cue);
      if (!sitsAtTop(original)) continue;
      kept.set(cue, original);
      now.add(cue);
      const asked = original.snapToLines ? Number(original.line) * step : (Number(original.line) / 100) * (high - margin * 2);
      // A line that would land on the one before it goes under that one, as the browser does with lines it draws itself.
      const own = Math.max(asked, below);
      below = own + cue.text.split("\n").length * step;
      cue.snapToLines = false;
      cue.line = ((start + own) / high) * 100;
      cue.lineAlign = "start";
    }
    kept.forEach((placement, cue) => {
      if (now.has(cue)) return;
      restore(cue, placement);
      kept.delete(cue);
    });
    player.toggleAttribute("data-cues-at-top", now.size > 0);
  };
  // Lines arrive as a stream plays and a choice changes the showing track, so each change places them again.
  const watch = (track: TextTrack) => track.addEventListener("cuechange", place);
  const onAdd = (event: TrackEvent) => {
    if (event.track) watch(event.track as TextTrack);
    place();
  };
  [...video.textTracks].forEach(watch);
  video.textTracks.addEventListener("change", place);
  video.textTracks.addEventListener("addtrack", onAdd);
  // The band's coming and going, a menu and a new size change where the lift and the top band leave room.
  const changes = new MutationObserver(place);
  changes.observe(player, { attributes: true, attributeFilter: ["data-band", "style"] });
  const sizes = new ResizeObserver(place);
  sizes.observe(video);
  // The lowering below the top band eases with the browser's own transition, which a line placed from here cannot
  // run, so it is read on every frame while that transition runs.
  let frame = 0;
  const follow = () => {
    place();
    frame = requestAnimationFrame(follow);
  };
  const onRun = (event: TransitionEvent) => {
    if (event.propertyName === "--top-drop" && !frame) follow();
  };
  const onEnd = (event: TransitionEvent) => {
    if (event.propertyName !== "--top-drop") return;
    cancelAnimationFrame(frame);
    frame = 0;
    place();
  };
  player.addEventListener("transitionrun", onRun);
  player.addEventListener("transitionend", onEnd);
  player.addEventListener("transitioncancel", onEnd);
  place();
  return () => {
    cancelAnimationFrame(frame);
    player.removeEventListener("transitionrun", onRun);
    player.removeEventListener("transitionend", onEnd);
    player.removeEventListener("transitioncancel", onEnd);
    changes.disconnect();
    sizes.disconnect();
    [...video.textTracks].forEach((track) => track.removeEventListener("cuechange", place));
    video.textTracks.removeEventListener("change", place);
    video.textTracks.removeEventListener("addtrack", onAdd);
    kept.forEach((placement, cue) => restore(cue, placement));
    player.removeAttribute("data-cues-at-top");
  };
}

export function useTopCues(player: HTMLElement | null, video: HTMLVideoElement | null) {
  useEffect(() => {
    if (!player || !video || !stylesMoveCaptions()) return;
    return holdTopCues(player, video);
  }, [player, video]);
}
