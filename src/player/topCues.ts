import { useEffect } from "react";
import { stylesMoveCaptions } from "./cuesAbove.ts";

// The page's styles lift subtitles by moving the box they are drawn in (player.css), and that carries a line the
// subtitle file puts at the top up with it and off the screen. Each line showing at the top is therefore placed from
// here: its top edge goes where the file asks, counted from the picture's top edge, pushed down by the lift to cancel
// it, and lower while the top band would cover it. The lift's easing is off while one shows, so the lines at the foot
// reach their raised place at once and these keep pace with it.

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

interface Top {
  readonly cue: VTTCue;
  readonly original: Placement;
  readonly asked: number;
}

function clampPercent(percent: number): number {
  return Math.min(100, Math.max(0, percent));
}

// Places the lines showing at the top and notes on `player` whether any does, and the room the lines need above a
// menu; returns what puts everything back.
function holdTopCues(player: HTMLElement, video: HTMLVideoElement): () => void {
  const kept = new Map<VTTCue, Placement>();
  let moving = false;
  let frame = 0;
  let noted = "";
  const place = () => {
    const high = video.getBoundingClientRect().height;
    if (high <= 0) return;
    const style = getComputedStyle(player);
    const margin = pixels(style, "--picture-margin");
    const start = pixels(style, "--foot-lift") + margin + pixels(style, "--top-drop");
    const step = lineStep(video);
    const asking = (original: Placement) => (original.snapToLines ? Number(original.line) * step : (Number(original.line) / 100) * (high - margin * 2));
    // The lines go top down as they are asked for, whatever order the file lists them in.
    const active = activeCues(video);
    const tops: Top[] = active
      .map((cue) => ({ cue, original: kept.get(cue) ?? placementOf(cue) }))
      .filter(({ original }) => sitsAtTop(original))
      .map(({ cue, original }) => ({ cue, original, asked: asking(original) }))
      .sort((one, other) => one.asked - other.asked);
    let below = 0;
    for (const { cue, original, asked } of tops) {
      kept.set(cue, original);
      // A line that would land on the one before it goes under that one, as the browser does with lines it draws itself.
      const own = Math.max(asked, below);
      below = own + cue.text.split("\n").length * step;
      cue.snapToLines = false;
      cue.line = clampPercent(((start + own) / high) * 100);
      cue.lineAlign = "start";
    }
    const now = new Set(tops.map(({ cue }) => cue));
    kept.forEach((placement, cue) => {
      if (now.has(cue)) return;
      restore(cue, placement);
      kept.delete(cue);
    });
    player.toggleAttribute("data-cues-at-top", now.size > 0);
    // The room both sets of lines need above the menu: the top ones down to where the last ends once the band is
    // shown, then the foot ones, which are as high as their lines, and the gap the menu leaves.
    const footLines = active.filter((cue) => !now.has(cue)).reduce((total, cue) => total + cue.text.split("\n").length, 0);
    const room = margin + pixels(style, "--top-drop-target") + below + footLines * step + pixels(style, "--sys-space-s");
    noteRoom(now.size > 0 ? `${room}px` : "");
    followWhileMoving();
  };
  // The room the lines need above the menu, for the menu; it tells the menu only when that changes.
  const noteRoom = (next: string) => {
    if (next === noted) return;
    noted = next;
    if (next) player.style.setProperty("--top-cues-room", next);
    else player.style.removeProperty("--top-cues-room");
    player.dispatchEvent(new Event("topcuesroom"));
  };
  // The lowering below the top band eases with the browser's own transition, which a line placed from here cannot
  // run, so it is read on every frame while that transition runs and a top line shows.
  const followWhileMoving = () => {
    if (!moving || !kept.size || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      place();
    });
  };
  const onRun = (event: TransitionEvent) => {
    if (event.propertyName !== "--top-drop") return;
    moving = true;
    place();
  };
  const onEnd = (event: TransitionEvent) => {
    if (event.propertyName !== "--top-drop") return;
    moving = false;
    cancelAnimationFrame(frame);
    frame = 0;
    place();
  };
  // Lines arrive as a stream plays and a choice changes the showing track, so each change places them again. Taking a
  // line out of a track while it shows fires no change of its own, so a line kept is checked again as the time moves.
  const watch = (track: TextTrack) => track.addEventListener("cuechange", place);
  const onAdd = (event: TrackEvent) => {
    if (event.track) watch(event.track as TextTrack);
    place();
  };
  const checkKept = () => {
    if (kept.size) place();
  };
  [...video.textTracks].forEach(watch);
  video.textTracks.addEventListener("change", place);
  video.textTracks.addEventListener("addtrack", onAdd);
  video.addEventListener("timeupdate", checkKept);
  // The band's coming and going, a menu and a new size change where the lift and the top band leave room.
  const changes = new MutationObserver(place);
  changes.observe(player, { attributes: true, attributeFilter: ["data-band", "style"] });
  const sizes = new ResizeObserver(place);
  sizes.observe(video);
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
    video.removeEventListener("timeupdate", checkKept);
    kept.forEach((placement, cue) => restore(cue, placement));
    player.removeAttribute("data-cues-at-top");
    noteRoom("");
  };
}

export function useTopCues(player: HTMLElement | null, video: HTMLVideoElement | null) {
  useEffect(() => {
    if (!player || !video || !stylesMoveCaptions()) return;
    return holdTopCues(player, video);
  }, [player, video]);
}
