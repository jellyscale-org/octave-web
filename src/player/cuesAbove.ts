import { useEffect } from "react";

// Where page styles cannot move captions (Firefox draws them out of the page's reach), the cues themselves move: every
// cue that rests at the foot ends as far above the video's foot as the styles lift the captions elsewhere (--foot-lift,
// player.css), and each goes back where it was when the hold ends.

export interface Placement {
  readonly snapToLines: boolean;
  readonly line: VTTCue["line"];
  readonly lineAlign: LineAlignSetting;
}

// A line number counts from the top when it is not negative; without snapping to lines, a line is a share of the
// picture's height from the top. A line the file leaves to the browser rests at the foot.
// shortcut: a large positive line number reads as top though it may fall low on the picture; no file seen sets one.
export function sitsAtTop(placement: Placement): boolean {
  if (placement.line === "auto") return false;
  if (placement.snapToLines) return placement.line >= 0;
  return placement.line < 50;
}

export function placementOf(cue: VTTCue): Placement {
  return { snapToLines: cue.snapToLines, line: cue.line, lineAlign: cue.lineAlign };
}

export function restore(cue: VTTCue, placement: Placement) {
  cue.snapToLines = placement.snapToLines;
  cue.line = placement.line;
  cue.lineAlign = placement.lineAlign;
}

// Chrome and Safari let the page move the box captions are drawn in (player.css).
export function stylesMoveCaptions(): boolean {
  return CSS.supports("selector(::-webkit-media-text-track-container)");
}

function showingCues(video: HTMLVideoElement): VTTCue[] {
  return [...video.textTracks]
    .filter((track) => track.mode === "showing")
    .flatMap((track) => [...(track.cues ?? [])])
    .filter((cue) => cue instanceof VTTCue);
}

// Holds the cues that rest at the foot above the lift `player` carries, from the video's foot; returns what puts them back.
// shortcut: cues showing together all end on the same line, and Firefox moves the later ones down below it where Chrome
// stacks them upward; stack them by their line counts if files that overlap cues turn up.
export function holdCuesAbove(player: HTMLElement, video: HTMLVideoElement): () => void {
  const kept = new Map<VTTCue, Placement>();
  const place = () => {
    const high = video.getBoundingClientRect().height;
    if (high <= 0) return;
    const lift = parseFloat(getComputedStyle(player).getPropertyValue("--foot-lift")) || 0;
    const line = Math.min(100, Math.max(0, ((high - lift) / high) * 100));
    for (const cue of showingCues(video)) {
      const original = kept.get(cue) ?? placementOf(cue);
      if (sitsAtTop(original)) continue;
      kept.set(cue, original);
      cue.snapToLines = false;
      cue.line = line;
      // Firefox draws a cue that doesn't snap to lines with "center" ending on its line and "end" centered on it
      // (dom/media/webvtt/vtt.sys.mjs moves the box up by its whole height for "center", half for "end").
      cue.lineAlign = "center";
    }
  };
  // Cues arrive as a stream plays and a choice changes the showing track, so each change places them again; so do the
  // band's coming and going, a menu and a new size, which change the lift.
  const watch = (track: TextTrack) => track.addEventListener("cuechange", place);
  const onAdd = (event: TrackEvent) => {
    if (event.track) watch(event.track as TextTrack);
    place();
  };
  [...video.textTracks].forEach(watch);
  video.textTracks.addEventListener("change", place);
  video.textTracks.addEventListener("addtrack", onAdd);
  const changes = new MutationObserver(place);
  changes.observe(player, { attributes: true, attributeFilter: ["data-band", "style"] });
  const sizes = new ResizeObserver(place);
  sizes.observe(video);
  place();
  return () => {
    changes.disconnect();
    sizes.disconnect();
    [...video.textTracks].forEach((track) => track.removeEventListener("cuechange", place));
    video.textTracks.removeEventListener("change", place);
    video.textTracks.removeEventListener("addtrack", onAdd);
    kept.forEach((placement, cue) => restore(cue, placement));
  };
}

export function useFootCues(player: HTMLElement | null, video: HTMLVideoElement | null) {
  useEffect(() => {
    if (!player || !video || stylesMoveCaptions()) return;
    return holdCuesAbove(player, video);
  }, [player, video]);
}
