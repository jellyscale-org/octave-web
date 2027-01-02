import assert from "node:assert/strict";
import { test } from "node:test";
import type { How } from "../contract/answers.ts";
import type { Track } from "../contract/models.ts";
import { isolate } from "../data/untrusted.ts";
import { technicalDetails, type DetailRow } from "./technicalDetails.ts";

function track(codec: string, marks: Partial<Track> = {}): Track {
  return {
    id: "track", kind: "audio", codec, channels: null, language: "eng", title: null, default: true, forced: false, hearingImpaired: false,
    audioDescription: false, commentary: false, beside: false, image: false, text: false, ...marks,
  };
}

const atmos = track("truehd", { channels: 8, atmos: true });
const subRip = track("subrip", { id: "words", kind: "subtitle", text: true });
const direct: How = {
  as: "as-it-is",
  picture: { sent: "as-it-is", codec: "hevc", width: 3840, height: 2160, hdr: "hdr10", shown: "hdr10" },
  sound: { sent: "as-it-is" },
  why: [],
};
const converted: How = {
  as: "converted",
  picture: { sent: "re-encoded", codec: "h264", width: 1920, height: 1080, filmCodec: "hevc", filmWidth: 3840, filmHeight: 2160, hdr: "hdr10", shown: "sdr" },
  sound: { sent: "converted", codec: "aac", channels: 2, filmCodec: "truehd", filmChannels: 8 },
  why: ["picture-not-played", "sound-not-played"],
};

function details(how: How, given: { sound?: Track; showing?: string; tracks?: Track[] } = {}) {
  const kind = how.as === "as-it-is" ? "file" : "stream";
  return technicalDetails({ how, kind, sound: given.sound, showing: given.showing, tracks: given.tracks ?? [] });
}

const rowOf = (rows: readonly DetailRow[], part: string) => rows.find((row) => row.part === part);
const plain = (...texts: string[]) => texts.map((text) => ({ text, differs: false }));
const bold = (...texts: string[]) => texts.map((text) => ({ text, differs: true }));

test("a film sent as it is gives the same facts on both sides, each ending as it is", () => {
  assert.deepEqual(details(direct, { sound: atmos, showing: "words", tracks: [subRip] }), [
    { part: "Delivery", original: ["Original file"], delivered: plain("Direct file") },
    { part: "Video", original: ["HEVC · 3840 × 2160", "HDR10"], delivered: plain("HEVC · 3840 × 2160", "HDR10 · as it is") },
    { part: "Audio", original: ["Dolby TrueHD Atmos", `${isolate("truehd")} · 8 channels (7.1)`], delivered: plain("Dolby TrueHD Atmos", `${isolate("truehd")} · 8 channels (7.1) · as it is`) },
    { part: "Subtitles", original: ["SubRip (SRT)", "In file"], delivered: bold("WebVTT") },
  ]);
});

test("a converted film sets the original's exact facts beside what arrives, and marks the lines that differ", () => {
  assert.deepEqual(details(converted, { sound: atmos }), [
    { part: "Delivery", original: ["Original file"], delivered: [...bold("HLS stream"), ...plain("Container repackaged")] },
    { part: "Video", original: ["HEVC · 3840 × 2160", "HDR10"], delivered: bold("H.264 · 1920 × 1080", "Standard range · re-encoded") },
    { part: "Audio", original: ["Dolby TrueHD Atmos", `${isolate("truehd")} · 8 channels (7.1)`], delivered: bold("AAC", `${isolate("aac")} · 2 channels · converted`) },
    { part: "Subtitles", original: [], delivered: plain("Off") },
  ]);
});

test("a line whose facts stay the same isn't marked, though the picture or the sound was converted", () => {
  const sameSize: How = { ...converted, picture: { ...converted.picture, codec: "hevc", width: 3840, height: 2160, shown: "hdr10" } };
  assert.deepEqual(rowOf(details(sameSize), "Video")?.delivered, plain("HEVC · 3840 × 2160", "HDR10 · re-encoded"));
  const sameSound: How = { ...converted, sound: { sent: "converted", codec: "aac", channels: 2, filmCodec: "aac", filmChannels: 2 } };
  assert.deepEqual(rowOf(details(sameSound, { sound: track("aac", { channels: 2 }) }), "Audio")?.delivered, plain("AAC", `${isolate("aac")} · 2 channels · converted`));
  // Fewer channels in the same format: only the line that gives the channels differs.
  const fewer = rowOf(details(sameSound, { sound: track("aac", { channels: 6 }) }), "Audio");
  assert.deepEqual(fewer?.original, ["AAC", `${isolate("aac")} · 6 channels (5.1)`]);
  assert.deepEqual(fewer?.delivered, [...plain("AAC"), ...bold(`${isolate("aac")} · 2 channels · converted`)]);
});

test("a fact the answer doesn't give is left out, and an original not known marks nothing", () => {
  const bare: How = {
    as: "converted",
    picture: { sent: "made-up", codec: "made-up-codec", width: 0, height: -1, hdr: "made-up-range", shown: "" },
    sound: { sent: "made-up" },
    why: [],
  };
  const rows = details(bare);
  assert.deepEqual(rowOf(rows, "Video"), { part: "Video", original: [], delivered: plain("Converted") });
  assert.deepEqual(rowOf(rows, "Audio"), { part: "Audio", original: [], delivered: plain("Converted") });
  assert.doesNotMatch(JSON.stringify(rows), /made-up|Unknown|undefined|0 ×/);
});

test("a sound names its codec raw, where the default view leaves an unnamed one out", () => {
  const rare = track("made-up-codec", { channels: 1 });
  assert.deepEqual(rowOf(details(direct, { sound: rare }), "Audio")?.original, [`${isolate("made-up-codec")} · 1 channel`]);
  // The film's track isn't known: what the answer says of it stands in.
  assert.deepEqual(rowOf(details(converted), "Audio")?.original, ["Dolby TrueHD", `${isolate("truehd")} · 8 channels (7.1)`]);
});

test("a codec name from the server is cleaned, cut short, and kept from reordering the words around it", () => {
  const original = (codec: string) => rowOf(details(direct, { sound: track(codec, { channels: 6 }) }), "Audio")?.original;
  assert.deepEqual(original("made\u202e-\u200bup\n"), [`${isolate("made-up")} · 6 channels (5.1)`]);
  assert.deepEqual(original("x".repeat(40)), [`${isolate(`${"x".repeat(30)}…`)} · 6 channels (5.1)`]);
  assert.deepEqual(original("\u200b"), ["6 channels (5.1)"]);
});

test("a picture sent as it is arrives in the film's range, whichever one the screen shows it in", () => {
  const shownStandard: How = { ...direct, picture: { ...direct.picture, shown: "sdr" } };
  assert.deepEqual(rowOf(details(shownStandard), "Video")?.delivered, plain("HEVC · 3840 × 2160", "HDR10 · as it is"));
});

test("another track sent as it is in place of a sound that didn't start isn't shown as the original", () => {
  const replaced: How = { ...direct, why: ["sound-did-not-start"] };
  assert.deepEqual(rowOf(details(replaced, { sound: atmos }), "Audio"), {
    part: "Audio", original: [], delivered: plain("Dolby TrueHD Atmos", `${isolate("truehd")} · 8 channels (7.1) · as it is`),
  });
});

test("a film whose HDR layers are lost under the same range name leaves the original's range out", () => {
  const baseLayer: How = { ...direct, picture: { ...direct.picture, rangePreservation: "base-layer-preservation" } };
  assert.deepEqual(rowOf(details(baseLayer), "Video"), { part: "Video", original: ["HEVC · 3840 × 2160"], delivered: plain("HEVC · 3840 × 2160", "HDR10 · as it is") });
});

test("a subtitle names its format and where it is kept, a text copy by the pictures it was read from", () => {
  const pictures = track("hdmv_pgs_subtitle", { id: "pictures", kind: "subtitle", image: true });
  const copy = track("webvtt", { id: "copy", kind: "subtitle", text: true, derivedFrom: "pictures" });
  const original = (showing: string, tracks: Track[]) => rowOf(details(direct, { showing, tracks }), "Subtitles")?.original;
  assert.deepEqual(original("copy", [pictures, copy]), ["PGS", "In file"]);
  assert.deepEqual(original("words", [{ ...subRip, beside: true }]), ["SubRip (SRT)", "Sidecar"]);
  assert.deepEqual(original("words", [{ ...subRip, codec: "made-up-codec" }]), ["In file"]);
  // One the stream carries that the title doesn't list: only how it arrives is known.
  assert.deepEqual(rowOf(details(converted, { showing: "0", tracks: [subRip] }), "Subtitles"), { part: "Subtitles", original: [], delivered: plain("WebVTT") });
});

// A Dolby Vision film sent without its layers above the HDR10 base.
const baseLayer: How["picture"] = {
  sent: "as-it-is", codec: "hevc", width: 3840, height: 2160, hdr: "hdr10", shown: "hdr10", rangePreservation: "base-layer-preservation",
  sourceProfile: "7.6", deliveredProfile: "hdr10",
};
const videoOf = (picture: How["picture"]) => rowOf(details({ ...direct, picture }), "Video");

test("a Profile 7 film playing in HDR10 without a re-encode says only its base layer plays", () => {
  assert.deepEqual(videoOf(baseLayer), {
    part: "Video",
    original: ["HEVC · 3840 × 2160", "Dolby Vision Profile 7"],
    delivered: [...plain("HEVC · 3840 × 2160"), { text: "HDR10", differs: true, note: "base layer only" }],
  });
});

test("a re-encoded Dolby Vision film names its profile, with the state as for any other film", () => {
  const picture = { ...converted.picture, sourceProfile: "7.6", deliveredProfile: "sdr", hdr: "dolby-vision" };
  const video = rowOf(details({ ...converted, picture }), "Video");
  assert.deepEqual(video?.original, ["HEVC · 3840 × 2160", "Dolby Vision Profile 7"]);
  assert.deepEqual(video?.delivered, bold("H.264 · 1920 × 1080", "Standard range · re-encoded"));
});

test("a Dolby Vision film names the delivered profile where Dolby Vision plays, and the range where it doesn't", () => {
  const eight = { ...baseLayer, hdr: "dolby-vision", sourceProfile: "8.1", deliveredProfile: "8.1" };
  assert.deepEqual(videoOf({ ...eight, shown: "dolby-vision" })?.delivered, plain("HEVC · 3840 × 2160", "Dolby Vision Profile 8.1 · as it is"));
  assert.deepEqual(videoOf(eight)?.original, ["HEVC · 3840 × 2160", "Dolby Vision Profile 8.1"]);
  assert.deepEqual(videoOf(eight)?.delivered, [...plain("HEVC · 3840 × 2160"), ...bold("HDR10 · as it is")]);
});

test("every Dolby Vision profile is named, without a .0 and with 7.6 as 7", () => {
  const named = (sourceProfile?: string) => videoOf({ ...baseLayer, sourceProfile, deliveredProfile: undefined })?.original[1];
  for (const [sent, name] of [["5.0", "5"], ["7.6", "7"], ["8.1", "8.1"], ["8.2", "8.2"], ["8.4", "8.4"], ["10.0", "10"], ["10.4", "10.4"]]) {
    assert.equal(named(sent), `Dolby Vision Profile ${name}`, sent);
  }
  for (const sent of ["8", "made-up", "8.1.2", "", undefined]) assert.equal(named(sent), undefined, String(sent));
});

test("a subtitle of pictures drawn beside the film arrives as pictures, and its text copy as WebVTT", () => {
  const pictures = track("hdmv_pgs_subtitle", { id: "pictures", kind: "subtitle", image: true });
  const copy = track("webvtt", { id: "copy", kind: "subtitle", text: true, derivedFrom: "pictures" });
  const here = (showing: string) => rowOf(details(direct, { showing, tracks: [pictures, copy] }), "Subtitles")?.delivered;
  assert.deepEqual(here("pictures"), plain("Pictures"));
  assert.deepEqual(here("copy"), bold("WebVTT"));
});
