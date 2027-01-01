// Apart from the engine, as every page asks what this browser plays and only the player needs the engine.
export function hasMediaSource(): boolean {
  return "MediaSource" in window || "ManagedMediaSource" in window;
}
