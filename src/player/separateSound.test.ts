import assert from "node:assert/strict";
import { test } from "node:test";
import type { TrackDelivery } from "../contract/models.ts";
import { heardSounds, renditionIndex, selectedRenditions } from "./separateSound.ts";

const rendition = (hlsRenditionId: string, groupId: string) => ({ hlsRenditionId, groupId, name: "English", codec: "aac", channels: 2 });
const apart = (trackId: string, hlsRenditions: ReturnType<typeof rendition>[]): TrackDelivery => ({ trackId, delivery: "separate-stream", fileOrder: null, reason: null, hlsRenditions });
const audio = [
  apart("english", [rendition("english.aac", "audio-aac"), rendition("english.eac3", "audio-eac3")]),
  apart("french", [rendition("french.aac", "audio-aac")]),
];
const delivered = (tracks: readonly TrackDelivery[]) => tracks.map((track) => track.delivery);

test("of the sounds in streams of their own, the one the answer selects is the one the stream carries", () => {
  assert.deepEqual(delivered(heardSounds({ audio, selectedAudioTrackId: "french" })), ["separate-stream", "in-stream"]);
  assert.deepEqual(delivered(heardSounds({ audio })), ["separate-stream", "separate-stream"]);
});

test("the selected sound is known by every name its stream has for it", () => {
  assert.deepEqual(selectedRenditions({ audio, selectedAudioTrackId: "english" }), ["english.aac", "english.eac3"]);
  assert.deepEqual(selectedRenditions({ audio: [{ trackId: "english", delivery: "in-stream", fileOrder: null, reason: null }], selectedAudioTrackId: "english" }), []);
});

test("the selected sound is found in the stream by its id, whatever it is called there", () => {
  const listed = (id: string | undefined, name: string) => ({ name, attrs: { "STABLE-RENDITION-ID": id } });
  const tracks = [listed("english.aac", "English"), listed("french.aac", "English"), listed(undefined, "Other")];

  assert.equal(renditionIndex(tracks, ["french.aac"]), 1);
  assert.equal(renditionIndex(tracks, ["german.aac"]), -1);
  assert.equal(renditionIndex(tracks, []), -1);
});
