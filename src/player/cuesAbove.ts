// Where page styles cannot move captions (Firefox draws them out of the page's reach), the cues themselves move:
// while an element is open over the picture, every showing cue ends just above it, and each goes back where it was
// when the element closes.

interface Placement {
  readonly snapToLines: boolean;
  readonly line: VTTCue["line"];
  readonly lineAlign: LineAlignSetting;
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

// Holds the cues `gap` px above the page height `edge` gives, while `cover` is open; returns what puts them back.
export function holdCuesAbove(video: HTMLVideoElement, cover: HTMLElement, gap: number, edge: () => number): () => void {
  const kept = new Map<VTTCue, Placement>();
  const place = () => {
    const box = video.getBoundingClientRect();
    if (box.height <= 0) return;
    const end = edge() - gap - box.top;
    const line = Math.min(100, Math.max(0, (end / box.height) * 100));
    for (const cue of showingCues(video)) {
      if (!kept.has(cue)) kept.set(cue, { snapToLines: cue.snapToLines, line: cue.line, lineAlign: cue.lineAlign });
      cue.snapToLines = false;
      cue.line = line;
      // Firefox draws a cue that doesn't snap to lines with "center" ending on its line and "end" centered on it
      // (dom/media/webvtt/vtt.sys.mjs moves the box up by its whole height for "center", half for "end").
      cue.lineAlign = "center";
    }
  };
  // Cues arrive as a stream plays and a choice changes the showing track, so each change places them again.
  const tracks = [...video.textTracks];
  const watch = (track: TextTrack) => track.addEventListener("cuechange", place);
  const onAdd = (event: TrackEvent) => {
    if (event.track) watch(event.track as TextTrack);
    place();
  };
  tracks.forEach(watch);
  video.textTracks.addEventListener("change", place);
  video.textTracks.addEventListener("addtrack", onAdd);
  const observer = new ResizeObserver(place);
  observer.observe(cover);
  observer.observe(video);
  place();
  return () => {
    observer.disconnect();
    [...video.textTracks].forEach((track) => track.removeEventListener("cuechange", place));
    video.textTracks.removeEventListener("change", place);
    video.textTracks.removeEventListener("addtrack", onAdd);
    kept.forEach((placement, cue) => {
      cue.snapToLines = placement.snapToLines;
      cue.line = placement.line;
      cue.lineAlign = placement.lineAlign;
    });
  };
}
