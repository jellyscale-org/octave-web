import assert from "node:assert/strict";
import { test } from "node:test";
import type { How, Track, TrackDelivery } from "../contract/models.ts";
import { words } from "../words.ts";
import { audioChoice, convertedNote, convertedSound, type SessionAudio } from "./audioChoices.ts";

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

test("the converted note names what changed, from both sides of the Play answer", () => {
  const trueHd = { filmCodec: "truehd", filmChannels: 8 };
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 6, ...trueHd }), false), "Converted by the server from Dolby TrueHD 7.1 to Dolby Digital Plus 5.1.");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, ...trueHd }), false), "Converted by the server from Dolby TrueHD 7.1 to stereo.");
  // Only the codec changed: the channels stay in the sentence, never "from stereo to stereo".
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, filmCodec: "ac3", filmChannels: 2 }), false), "Converted by the server from Dolby Digital to AAC, still stereo.");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 8, ...trueHd }), false), "Converted by the server from Dolby TrueHD to Dolby Digital Plus, still 7.1.");
  // Any conversion loses Atmos, including one that keeps the channels.
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 6, ...trueHd }), true), "Converted by the server from Dolby TrueHD 7.1 to Dolby Digital Plus 5.1, without Atmos.");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 8, ...trueHd }), true), "Converted by the server from Dolby TrueHD to Dolby Digital Plus, still 7.1, without Atmos.");
  // A format the design doesn't name, on either side, takes the general wording.
  assert.equal(convertedNote(converted({ sent: "converted", codec: "opus", channels: 8, filmCodec: "ac3", filmChannels: 8 }), false), words["tracks.convertedToPlay"]());
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, filmChannels: 6 }, ["sound-not-played", "fewer-channels"]), false), words["tracks.convertedFewerChannels"]());
  assert.equal(convertedNote(converted({ sent: "converted", ...trueHd }, ["sound-not-played", "fewer-channels"]), false), words["tracks.convertedFewerChannels"]());
  assert.equal(convertedNote(converted({ sent: "converted", ...trueHd }), false), words["tracks.convertedToPlay"]());
  // A value the contract may add later counts as converted.
  assert.equal(convertedNote(converted({ sent: "made-up", codec: "aac", channels: 2, ...trueHd }), false), "Converted by the server from Dolby TrueHD 7.1 to stereo.");
  assert.equal(convertedNote(asItIs, false), undefined);
});

test("how it plays uses the same conversion sentence, without claiming a lost Atmos it cannot know", () => {
  assert.equal(convertedSound(converted({ sent: "converted", codec: "aac", channels: 2, filmCodec: "ac3", filmChannels: 6 })), "Converted by the server from Dolby Digital 5.1 to stereo.");
  assert.equal(convertedSound(converted({ sent: "converted", codec: "aac", channels: 2, filmCodec: "ac3", filmChannels: 2 })), "Converted by the server from Dolby Digital to AAC, still stereo.");
  assert.equal(convertedSound(asItIs), undefined);
});

function sessionAudio(tracks: TrackDelivery[], how: How, refusedId?: string): SessionAudio {
  return { versionId: "version", tracks, how, plays: ["aac", "opus"], picks: true, refusedId };
}

const english = track("en", "eac3", 6, { default: true });
const french = track("fr", "opus", 6, { language: "fre" });
const commentary = track("dts", "dts", 2, { commentary: true });

test("the column marks only the one track the answer sends, and notes every other track by what the server would do", () => {
  const sent: TrackDelivery[] = [
    { trackId: "en", delivery: "in-file", fileOrder: 0, reason: null },
    { trackId: "fr", delivery: "unavailable", fileOrder: 1, reason: "player-plays-default-audio-only" },
    { trackId: "dts", delivery: "unavailable", fileOrder: 2, reason: "player-plays-default-audio-only" },
  ];
  const choice = audioChoice([english, french, commentary], sessionAudio(sent, asItIs, "fr"), () => undefined);
  assert.equal(choice.playingId, "en");
  // Each label names the format where the design names one.
  assert.deepEqual(choice.rows.map((row) => row.label), ["English 5.1, Dolby Digital Plus, original", "French 5.1", "English stereo, DTS, commentary"]);
  const atmos = audioChoice([track("t", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(atmos.rows[0]?.label, "English 7.1, Dolby TrueHD Atmos");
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

function labelOf(track: Track): string | undefined {
  return audioChoice([track], sessionAudio([], asItIs), () => undefined).rows[0]?.label;
}

test("a label names the format ffprobe profiles, and adds Atmos only where the server says the track has it", () => {
  assert.equal(labelOf(track("a", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: true })), "English 7.1, Dolby TrueHD Atmos");
  assert.equal(labelOf(track("b", "eac3", 6, { profile: "Dolby Digital Plus + Dolby Atmos", atmos: true })), "English 5.1, Dolby Digital Plus Atmos");
  assert.equal(labelOf(track("c", "dts", 8, { profile: "DTS-HD MA" })), "English 7.1, DTS-HD MA");
  assert.equal(labelOf(track("d", "dts", 8, { profile: "DTS-HD MA + DTS:X" })), "English 7.1, DTS-HD MA");
  assert.equal(labelOf(track("e", "ac3", 6, { profile: "Dolby Digital" })), "English 5.1, Dolby Digital");
  // Atmos absent means not known to carry it, so the label makes no claim.
  assert.equal(labelOf(track("f", "truehd", 8, { profile: "Dolby TrueHD" })), "English 7.1, Dolby TrueHD");
  // A profile the design doesn't name, and a title that says Atmos, add nothing.
  assert.equal(labelOf(track("g", "dts", 6, { profile: "DTS 96/24", title: "English Atmos" })), "English 5.1, DTS");
  // The file's own main track is the title's original sound, and says so after its format.
  assert.equal(labelOf(track("h", "aac", 6, { default: true })), "English 5.1, AAC, original");
  // A track's purpose follows its format.
  assert.equal(labelOf(track("i", "ac3", 2, { commentary: true })), "English stereo, Dolby Digital, commentary");
  assert.equal(labelOf(track("j", "ac3", 2, { audioDescription: true })), "English stereo, Dolby Digital, audio description");
  assert.equal(labelOf(track("k", "ac3", 2, { hearingImpaired: true })), "English stereo, Dolby Digital, for the deaf or hard of hearing");
});
