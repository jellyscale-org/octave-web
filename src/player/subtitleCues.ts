export interface CueInterval {
  readonly startTime: number;
  readonly endTime: number;
  readonly body: string;
}

function timestamp(value: string): number | undefined {
  const [clock, fraction] = value.split(".");
  const parts = clock?.split(":") ?? [];
  const seconds = Number(parts[parts.length - 1]);
  const minutes = Number(parts[parts.length - 2] ?? 0);
  const hours = Number(parts.length > 2 ? parts[0] : 0);
  const millis = Number((fraction ?? "").padEnd(3, "0").slice(0, 3));
  if (fraction === undefined || parts.length < 2 || parts.length > 3) return undefined;
  if (![seconds, minutes, hours, millis].every((part) => Number.isInteger(part) && part >= 0)) return undefined;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

// The cue timings and text of a WebVTT file, in the file's own times. Blocks without a timing, or with no text
// after it, carry no cue to show.
export function parseCues(text: string): CueInterval[] {
  const cues: CueInterval[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const timingAt = lines.findIndex((line) => line.includes("-->"));
    if (timingAt < 0) continue;
    const [startRaw = "", endRaw = ""] = (lines[timingAt] ?? "").split("-->").map((part) => part.trim().split(/\s+/)[0] ?? "");
    const startTime = timestamp(startRaw);
    const endTime = timestamp(endRaw);
    const body = lines.slice(timingAt + 1).join("\n").trim();
    if (startTime === undefined || endTime === undefined || endTime <= startTime || body === "") continue;
    cues.push({ startTime, endTime, body });
  }
  return cues;
}

// One text track per subtitle choice, made with addTextTrack so nothing is loaded from an address.
// The browser draws the showing one by the device's caption settings.
export class SubtitleCues {
  private readonly tracks = new Map<string, TextTrack>();
  private readonly seen = new Set<string>();
  private readonly video: HTMLVideoElement;
  private shown: string | undefined;

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  add(id: string, name: string, language: string, cues: readonly VTTCue[]) {
    const track = this.trackFor(id, name, language);
    for (const cue of cues) {
      // A segment parsed again after a seek brings the same cues.
      const key = `${id}|${cue.startTime}|${cue.endTime}|${cue.text}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      track.addCue(cue);
    }
  }

  // Cues have come for this choice before, so showing it needs nothing more to load.
  has(id: string): boolean {
    return this.tracks.has(id);
  }

  show(id: string | undefined) {
    this.shown = id;
    this.tracks.forEach((track, trackId) => {
      track.mode = trackId === id ? "showing" : "disabled";
    });
  }

  // The track itself stays on the video, which can't take one away, and is used again for the same choice.
  empty(id: string) {
    const track = this.tracks.get(id);
    if (!track) return;
    const { mode } = track;
    // A disabled track doesn't give its cues.
    track.mode = "hidden";
    [...(track.cues ?? [])].forEach((cue) => track.removeCue(cue));
    track.mode = mode;
    this.seen.forEach((key) => {
      if (key.startsWith(`${id}|`)) this.seen.delete(key);
    });
  }

  clear() {
    this.show(undefined);
    [...this.tracks.keys()].forEach((id) => this.empty(id));
    this.tracks.clear();
  }

  private trackFor(id: string, name: string, language: string): TextTrack {
    const existing = this.tracks.get(id);
    if (existing) return existing;
    const track = this.video.addTextTrack("subtitles", name, language);
    track.mode = id === this.shown ? "showing" : "disabled";
    this.tracks.set(id, track);
    return track;
  }
}
