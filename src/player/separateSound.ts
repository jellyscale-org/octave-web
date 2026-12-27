import type { Playback } from "../contract/answers.ts";
import type { TrackDelivery } from "../contract/models.ts";

// A sound that comes in a stream of its own, beside the picture's. The player plays only the one the answer selects and
// switches to no other in that stream, so a new pick asks for a new Play.

type Selection = Pick<Playback, "audio" | "selectedAudioTrackId">;

// The selected sound counts as one carried in the stream, for the menus and for naming a sound that fails.
export function heardSounds({ audio, selectedAudioTrackId }: Selection): TrackDelivery[] {
  return audio.map((track) => {
    if (track.delivery !== "separate-stream" || track.trackId !== selectedAudioTrackId) return track;
    return { ...track, delivery: "in-stream" };
  });
}

// The ids the stream has for the selected sound, one for each codec it comes in; none where it comes with the picture.
export function selectedRenditions({ audio, selectedAudioTrackId }: Selection): string[] {
  const selected = audio.find((track) => track.trackId === selectedAudioTrackId);
  return (selected?.hlsRenditions ?? []).map((rendition) => rendition.hlsRenditionId);
}

// Where the wanted sound is in the player's list of the stream's sounds; -1 where it isn't there.
export function renditionIndex(tracks: readonly { readonly attrs: { readonly "STABLE-RENDITION-ID"?: string } }[], wanted: readonly string[]): number {
  return tracks.findIndex((track) => wanted.includes(track.attrs["STABLE-RENDITION-ID"] ?? ""));
}
