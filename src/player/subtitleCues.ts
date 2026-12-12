import type { MediaPlaylist } from "hls.js";

// One text track per subtitle choice, made with addTextTrack so nothing is loaded from an address.
// The browser draws the showing one by the device's caption settings.
export class SubtitleCues {
  private readonly tracks = new Map<number, TextTrack>();
  private readonly seen = new Set<string>();
  private readonly video: HTMLVideoElement;
  private shown = -1;

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  add(index: number, playlist: MediaPlaylist, cues: readonly VTTCue[]) {
    const track = this.trackFor(index, playlist);
    for (const cue of cues) {
      // A segment parsed again after a seek brings the same cues.
      const key = `${index}|${cue.startTime}|${cue.endTime}|${cue.text}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      track.addCue(cue);
    }
  }

  // Cues have come for this choice before, so showing it needs nothing more to load.
  has(index: number): boolean {
    return this.tracks.has(index);
  }

  show(index: number) {
    this.shown = index;
    this.tracks.forEach((track, trackIndex) => {
      track.mode = trackIndex === index ? "showing" : "disabled";
    });
  }

  clear() {
    this.tracks.forEach((track) => {
      [...(track.cues ?? [])].forEach((cue) => track.removeCue(cue));
      track.mode = "disabled";
    });
    this.tracks.clear();
    this.seen.clear();
  }

  private trackFor(index: number, playlist: MediaPlaylist): TextTrack {
    const existing = this.tracks.get(index);
    if (existing) return existing;
    const track = this.video.addTextTrack("subtitles", playlist.name, playlist.lang ?? "");
    track.mode = index === this.shown ? "showing" : "disabled";
    this.tracks.set(index, track);
    return track;
  }
}
