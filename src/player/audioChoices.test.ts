import assert from "node:assert/strict";
import { test } from "node:test";
import type { How, Track, TrackDelivery } from "../contract/models.ts";
import { words } from "../words.ts";
import { audioChoice, convertedNote, type SessionAudio } from "./audioChoices.ts";

function track(id: string, codec: string, channels: number, marks: Partial<Track> = {}): Track {
  return {
    id, kind: "audio", codec, channels, language: "eng", title: null, default: false, forced: false, hearingImpaired: false,
    audioDescription: false, commentary: false, beside: false, image: false, text: false, ...marks,
  };
}

const picture = { sent: "as-it-is", codec: "h264", width: 1920, height: 1080, hdr: "sdr", shown: "sdr" };

function converted(sound: How["sound"], why: string[] = ["sound-not-played"]): How {
  return { as: "converted", picture, sound, container: { sent: "converted" }, why };
}

const asItIs: How = { as: "as-it-is", picture, sound: { sent: "as-it-is" }, container: { sent: "as-it-is" }, why: [] };

test("the converted note names the film's sound and what the server sends, by the answer's channels and format", () => {
  const trueHd = track("a", "truehd", 8);
  assert.equal(convertedNote(trueHd, converted({ sent: "converted", codec: "eac3", channels: 6 })), "Converted by the server from Dolby TrueHD 7.1 to Dolby Digital Plus 5.1.");
  assert.equal(convertedNote(trueHd, converted({ sent: "converted", codec: "aac", channels: 2 })), "Converted by the server from Dolby TrueHD 7.1 to stereo.");
  assert.equal(convertedNote(trueHd, converted({ sent: "converted" }, ["sound-not-played", "fewer-channels"])), words["tracks.convertedFewerChannels"]());
  assert.equal(convertedNote(trueHd, converted({ sent: "converted" })), words["tracks.convertedToPlay"]());
  // A value the contract may add later counts as converted.
  assert.equal(convertedNote(trueHd, converted({ sent: "made-up", codec: "aac", channels: 2 })), "Converted by the server from Dolby TrueHD 7.1 to stereo.");
  assert.equal(convertedNote(trueHd, asItIs), undefined);
  // A film sound in a format the design doesn't name takes the general wording.
  assert.equal(convertedNote(track("b", "opus", 6), converted({ sent: "converted", codec: "aac", channels: 2 }, ["sound-not-played", "fewer-channels"])), words["tracks.convertedFewerChannels"]());
});

function sessionAudio(tracks: TrackDelivery[], how: How, refusedId?: string): SessionAudio {
  return { versionId: "version", tracks, how, plays: ["aac", "opus"], picks: true, refusedId };
}

const english = track("en", "eac3", 6, { default: true });
const french = track("fr", "opus", 6, { language: "fre" });
const commentary = track("dts", "dts", 6, { commentary: true });

test("the column marks only the one track the answer sends, and notes every other track by what the server would do", () => {
  const sent: TrackDelivery[] = [
    { trackId: "en", delivery: "in-file", fileOrder: 0, reason: null },
    { trackId: "fr", delivery: "unavailable", fileOrder: 1, reason: "player-plays-default-audio-only" },
    { trackId: "dts", delivery: "unavailable", fileOrder: 2, reason: "player-plays-default-audio-only" },
  ];
  const choice = audioChoice([english, french, commentary], sessionAudio(sent, asItIs, "fr"), () => undefined);
  assert.equal(choice.playingId, "en");
  assert.deepEqual(choice.rows.map((row) => row.note), [
    undefined,
    words["tracks.unavailable"](),
    words["tracks.browserDoesNotPlay"]({ format: "DTS" }),
  ]);

  const picks: string[] = [];
  const picking = audioChoice([english, french, commentary], sessionAudio(sent, asItIs), (id) => picks.push(id));
  picking.choose("en");
  picking.choose("fr");
  assert.deepEqual(picks, ["fr"]);

  const unknown = audioChoice([english, french], sessionAudio([], asItIs), () => undefined);
  assert.equal(unknown.playingId, undefined);
  assert.equal(unknown.rows[1]?.note, words["tracks.mainTrackOnly"]());
});
