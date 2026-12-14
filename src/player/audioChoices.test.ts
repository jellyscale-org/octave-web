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
  // Atmos, which the server reports, is lost in any converted sound.
  const atmos = track("c", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: true });
  assert.equal(convertedNote(atmos, converted({ sent: "converted", codec: "eac3", channels: 6 })), "Converted by the server from Dolby TrueHD 7.1 to Dolby Digital Plus 5.1, without Atmos.");
  // A title that mentions Atmos is no claim of it.
  const titled = track("d", "truehd", 8, { title: "English Atmos" });
  assert.equal(convertedNote(titled, converted({ sent: "converted", codec: "eac3", channels: 6 })), "Converted by the server from Dolby TrueHD 7.1 to Dolby Digital Plus 5.1.");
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
  // Each label names the format where the design names one.
  assert.deepEqual(choice.rows.map((row) => row.label), ["English 5.1, Dolby Digital Plus, original", "French 5.1", "English 5.1, commentary, DTS"]);
  const atmos = audioChoice([track("t", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(atmos.rows[0]?.label, "English 7.1, Dolby TrueHD Atmos");
  assert.deepEqual(choice.rows.map((row) => row.note), [
    words["tracks.sentAsItIs"]({ format: "Dolby Digital Plus" }),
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
});

function notePlaying(entry: Track): string | undefined {
  const sent: TrackDelivery[] = [{ trackId: entry.id, delivery: "in-file", fileOrder: 0, reason: null }];
  return audioChoice([entry], sessionAudio(sent, asItIs), () => undefined).rows[0]?.note;
}

test("a surround track sent as it is says so once it plays; a stereo, audio-described or unnamed-format one says nothing", () => {
  assert.equal(notePlaying(track("a", "eac3", 6, { default: true })), words["tracks.sentAsItIs"]({ format: "Dolby Digital Plus" }));
  assert.equal(notePlaying(track("b", "aac", 2, { default: true })), undefined);
  assert.equal(notePlaying(track("c", "aac", 1, { default: true })), undefined);
  assert.equal(notePlaying(track("d", "eac3", 6, { default: true, audioDescription: true })), undefined);
  assert.equal(notePlaying(track("e", "opus", 6, { default: true })), undefined);
  // A track that doesn't play carries no note in the list.
  const waiting = track("f", "aac", 6);
  const sent: TrackDelivery[] = [{ trackId: waiting.id, delivery: "unavailable", fileOrder: 0, reason: "player-plays-default-audio-only" }];
  assert.equal(audioChoice([waiting], sessionAudio(sent, asItIs), () => undefined).rows[0]?.note, words["tracks.mainTrackOnly"]());
});
