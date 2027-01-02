import assert from "node:assert/strict";
import { test } from "node:test";
import type { How } from "../contract/answers.ts";
import type { Track } from "../contract/models.ts";
import { howItPlays, versionPlaying, type HowRow } from "./howItPlays.ts";

function track(codec: string, channels: number | null, marks: Partial<Track> = {}): Track {
  return {
    id: "sound", kind: "audio", codec, channels, language: "eng", title: null, default: true, forced: false, hearingImpaired: false,
    audioDescription: false, commentary: false, beside: false, image: false, text: false, ...marks,
  };
}

const fourK = { sent: "as-it-is", codec: "hevc", width: 3840, height: 2160, hdr: "hdr10", shown: "hdr10" };
const kept = { ...fourK, rangePreservation: "full-preservation" };
const asItIs: How = { as: "as-it-is", picture: kept, sound: { sent: "as-it-is" }, why: [] };
const atmos = track("truehd", 8, { atmos: true });

// Both parts converted, for the reasons that say so.
const bothConverted: Pick<How, "picture" | "sound"> = { picture: { ...fourK, sent: "re-encoded" }, sound: { sent: "converted" } };

function how(changes: Partial<How>): How {
  return { ...asItIs, as: "converted", ...changes };
}

function rowOf(rows: readonly HowRow[], part: string): HowRow | undefined {
  return rows.find((row) => row.part === part);
}

function view(answer: How | undefined, sound: Track | undefined = atmos, version?: string) {
  return howItPlays({ how: answer, sound, subtitles: "English", version });
}

test("a film sent as it is says nothing is converted and shows each part the same on both sides", () => {
  const shown = view(asItIs);
  assert.equal(shown.summary, "Playing as it is: nothing converted, nothing lost.");
  assert.deepEqual(shown.notes, []);
  assert.deepEqual(shown.rows, [
    { part: "Picture", film: "4K", here: "4K", differs: false },
    { part: "Range", film: "HDR10", here: "HDR10", differs: false },
    { part: "Sound", film: "English 7.1, Dolby TrueHD Atmos", here: "English 7.1, Dolby TrueHD Atmos", differs: false },
    { part: "Subtitles", film: "English", here: "English", differs: false },
  ]);
});

test("the summary names what the server converts, and what it sends as it is where that fits", () => {
  const reEncoded = { ...fourK, sent: "re-encoded" };
  const convertedSound = { sent: "converted", codec: "aac", channels: 2, filmCodec: "truehd", filmChannels: 8 };
  assert.equal(view(how({ picture: reEncoded })).summary, "Picture converted for this device. Sound plays as it is.");
  assert.equal(view(how({ sound: convertedSound })).summary, "Sound converted for this device. Picture plays as it is.");
  assert.equal(view(how({ picture: reEncoded, sound: convertedSound })).summary, "Picture and sound are converted for this device.");
  assert.equal(view(how({})).summary, "Repackaged for this device. Picture and sound play as they are.");
  assert.equal(view({ ...asItIs, picture: { ...fourK, hdr: "hdr10-plus" } }).summary, "Sent as it is. This device changes the range.");
});

test("values the contract may add later count as converted, and nothing raw is shown", () => {
  const future = view({
    as: "made-up",
    picture: { ...fourK, sent: "made-up", hdr: "made-up-range", shown: "sdr", filmWidth: undefined },
    sound: { sent: "made-up" },
    why: ["made-up-reason", "another-made-up-reason"],
  });
  assert.equal(future.summary, "Picture and sound are converted for this device.");
  // Unknown codes say one general sentence, once, under the summary.
  assert.deepEqual(future.notes, ["Converted to play on this device."]);
  // The film's size and range aren't known, and the sound sent has no channels: each is left out, never "Unknown".
  assert.deepEqual(rowOf(future.rows, "Picture"), { part: "Picture", film: undefined, here: "4K", differs: false });
  assert.deepEqual(rowOf(future.rows, "Range"), { part: "Range", film: undefined, here: "Standard range", differs: false });
  assert.deepEqual(rowOf(future.rows, "Sound"), { part: "Sound", film: "English 7.1, Dolby TrueHD Atmos", here: undefined, differs: false });
  assert.equal(JSON.stringify(future).includes("made-up"), false);
  assert.equal(JSON.stringify(future).includes("Unknown"), false);
  // Converted as a whole, with each part named as sent as it is.
  assert.equal(view({ ...asItIs, as: "made-up" }).summary, "Converted to play on this device.");
  // The summary's sentence isn't said again as the reason.
  assert.deepEqual(view({ ...asItIs, as: "made-up", why: ["made-up-reason"] }).notes, []);
});

test("with no answer from the server only the subtitles show, with no summary and no verdict", () => {
  const shown = howItPlays({ how: undefined, sound: undefined, subtitles: "English" });
  assert.equal(shown.summary, undefined);
  assert.deepEqual(shown.notes, []);
  assert.deepEqual(shown.rows, [{ part: "Subtitles", film: "English", here: "English", differs: false }]);
  assert.deepEqual(howItPlays({ how: undefined, sound: undefined, subtitles: "Off" }).rows[0]?.here, "Off");
});

test("a sound whose track isn't known leaves the Sound row out unless a reason explains it", () => {
  const unknownTrack = (answer: How) => howItPlays({ how: answer, sound: undefined, subtitles: "Off" }).rows;
  assert.equal(rowOf(unknownTrack(asItIs), "Sound"), undefined);
  const converted = how({ sound: { sent: "converted", codec: "aac", channels: 2, filmCodec: "dts", filmChannels: 6 }, why: ["sound-not-played"] });
  assert.deepEqual(rowOf(unknownTrack(converted), "Sound"), {
    part: "Sound", film: undefined, here: undefined, differs: false, why: "This device doesn’t support DTS, so the sound is converted.",
  });
});

test("the board's case: HDR10 converted to standard range and TrueHD Atmos converted, each reason under its row", () => {
  const shown = view(how({
    picture: { ...fourK, sent: "re-encoded", codec: "h264", filmWidth: 3840, filmHeight: 2160, shown: "sdr" },
    sound: { sent: "converted", codec: "eac3", channels: 6, filmCodec: "truehd", filmChannels: 8 },
    why: ["picture-not-played", "range-not-played", "standard-range", "sound-not-played", "fewer-channels"],
  }));
  assert.equal(shown.summary, "Picture and sound are converted for this device.");
  assert.deepEqual(shown.notes, []);
  assert.deepEqual(shown.rows, [
    { part: "Picture", film: "4K", here: "4K", differs: false },
    {
      part: "Range", film: "HDR10", here: "Standard range", differs: true,
      why: "This device doesn’t support HDR10, so the picture is converted. Converted to standard range, with colors adjusted to look right on any screen.",
    },
    { part: "Sound", film: "English 7.1, Dolby TrueHD Atmos", here: "English 5.1", differs: true, why: "This device doesn’t support Dolby TrueHD, so the sound is converted." },
    { part: "Subtitles", film: "English", here: "English", differs: false },
  ]);
});

test("every published reason says its sentence once, in the server's order, under the row it explains", () => {
  const reEncoded = { ...fourK, sent: "re-encoded", width: 1920, height: 1080, filmWidth: 3840, filmHeight: 2160 };
  const say = (why: string[], picture = reEncoded) => howItPlays({ how: how({ picture, why }), sound: atmos, subtitles: "English", limit: 720 });
  assert.equal(rowOf(say(["picture-limit", "fewer-lines"]).rows, "Picture")?.why, "Converted to fit your limit of 720p.");
  assert.equal(rowOf(say(["picture-not-played", "size-not-played", "fewer-lines"]).rows, "Picture")?.why, "This device plays up to 1080p, so the picture is converted.");
  assert.equal(rowOf(say(["picture-not-played", "interlaced-not-played"]).rows, "Picture")?.why, "This device doesn’t support interlaced pictures, so the picture is converted.");
  assert.equal(rowOf(say(["picture-not-played", "frame-rate-not-played"]).rows, "Picture")?.why, "This device doesn’t support this frame rate, so the picture is converted.");
  assert.equal(rowOf(say(["picture-not-played", "failed-on-device"]).rows, "Picture")?.why, "The picture didn’t play on this device, so it’s converted.");
  assert.equal(rowOf(say(["picture-not-played"]).rows, "Picture")?.why, "This device doesn’t support this film’s picture, so it’s converted.");
  assert.equal(rowOf(say(["picture-not-kept"]).rows, "Picture")?.why, "This file’s picture can’t play as it is, so it’s converted.");
  assert.equal(rowOf(say(["range-not-converted"]).rows, "Range")?.why, "This film is Dolby Vision only, which can’t be converted to standard range yet.");
  assert.equal(rowOf(say(["standard-range"]).rows, "Range")?.why, "Converted to standard range, with colors adjusted to look right on any screen.");
  // Two ways the picture didn't play: both are said, each under its own row, and the picture's own reason first.
  const both = say(["picture-not-played", "size-not-played", "range-not-played", "fewer-lines", "standard-range"]);
  assert.equal(rowOf(both.rows, "Picture")?.why, "This device plays up to 1080p, so the picture is converted.");
  assert.equal(rowOf(both.rows, "Range")?.why, "This device doesn’t support HDR10, so the picture is converted. Converted to standard range, with colors adjusted to look right on any screen.");
  // Fewer lines has no sentence: the values show it, and differ.
  assert.deepEqual(rowOf(say(["fewer-lines"]).rows, "Picture"), { part: "Picture", film: "4K", here: "1080p", differs: true });
  // A reason about the file sits under the summary, in the server's order, with unknown codes said once.
  const file = say(["player-misreads-file", "made-up-reason", "container-not-played", "another-made-up-reason"]);
  assert.deepEqual(file.notes, [
    "This device reads this file’s timing wrong, so it’s repackaged as it plays.",
    "Converted to play on this device.",
    "This device can’t open this kind of file, so it’s repackaged as it plays.",
  ]);
  // The same reason twice is said once.
  assert.equal(rowOf(say(["picture-limit", "picture-limit"]).rows, "Picture")?.why, "Converted to fit your limit of 720p.");
});

test("every reason the contract publishes has words of its own, or shows in the values", () => {
  const general = "Converted to play on this device.";
  const published = [
    "picture-limit", "rendition-chosen", "picture-not-played", "size-not-played", "interlaced-not-played", "range-not-played", "frame-rate-not-played",
    "failed-on-device", "picture-not-kept", "range-not-converted", "container-not-played", "player-misreads-file", "standard-range",
    "machines-too-slow", "sound-did-not-start", "sound-not-played",
  ];
  const said = (code: string) => {
    // The limit says its cause under each part it changed, so it is asked about the picture alone.
    const answer = code === "picture-limit" ? how({ picture: bothConverted.picture, why: [code] }) : how({ ...bothConverted, why: [code] });
    const shown = howItPlays({ how: answer, sound: undefined, subtitles: "English", limit: code === "picture-limit" ? 720 : undefined });
    return [...shown.notes, ...shown.rows.flatMap((row) => row.why ?? [])];
  };
  for (const code of published) {
    assert.equal(said(code).length, 1, code);
    assert.notEqual(said(code)[0], general, code);
  }
  assert.deepEqual(said("data-cap"), []);
  assert.deepEqual(said("fewer-lines"), []);
  assert.deepEqual(said("fewer-channels"), []);
  assert.deepEqual(said("made-up-reason"), [general]);
  assert.deepEqual(said(""), [general]);
});

test("a picture chosen, a conversion too slow for HDR and a sound that didn't start each say so in place of the vaguer reason", () => {
  const why = (codes: string[], part: string) => rowOf(view(how({ ...bothConverted, why: codes })).rows, part)?.why;
  assert.equal(why(["rendition-chosen", "fewer-lines"], "Picture"), "Converted to the picture chosen for this film.");
  assert.equal(why(["standard-range", "machines-too-slow"], "Range"), "This film’s HDR can’t be converted fast enough, so it plays in standard range.");
  assert.equal(why(["sound-did-not-start", "sound-not-played"], "Sound"), "The sound didn’t start on this device, so it’s converted.");
});

test("busy machines say HDR can’t be converted right now, unless the device or the viewer’s limit is the reason", () => {
  const busy = "This film’s HDR can’t be converted right now, so it plays in standard range.";
  const made = "Converted to standard range, with colors adjusted to look right on any screen.";
  const said = (codes: string[], limit?: 720) => howItPlays({ how: how({ ...bothConverted, picture: { ...bothConverted.picture, shown: "sdr" }, why: codes }), sound: undefined, subtitles: "English", limit, heldByScreen: true });
  const range = (codes: string[], limit?: 720) => rowOf(said(codes, limit).rows, "Range")?.why;
  assert.equal(range(["standard-range", "machines-busy"]), busy);
  assert.deepEqual(said(["standard-range", "machines-busy"]).notes, []);
  assert.deepEqual(said(["machines-busy"]).notes, []);
  assert.equal(range(["standard-range", "machines-busy", "machines-too-slow"]), "This film’s HDR can’t be converted fast enough, so it plays in standard range.");
  const device = range(["range-not-played", "standard-range", "machines-busy"]) ?? "";
  assert.ok(device.endsWith(made) && !device.includes(busy), device);
  assert.equal(range(["standard-range", "machines-busy", "picture-limit"], 720), "Converted to fit your limit.");
});

test("a film whose HDR layers are lost under the same range name never claims nothing is lost, nor names the film's own range", () => {
  const baseLayer = view({ ...asItIs, picture: { ...fourK, rangePreservation: "base-layer-preservation" } });
  assert.equal(baseLayer.summary, "Sent without part of the film’s HDR. Nothing is converted.");
  assert.deepEqual(rowOf(baseLayer.rows, "Range"), { part: "Range", film: undefined, here: "HDR10", differs: false });
  // Where the names already differ, both are known.
  const plus = view({ ...asItIs, picture: { ...fourK, hdr: "hdr10-plus", rangePreservation: "base-layer-preservation" } });
  assert.deepEqual(rowOf(plus.rows, "Range"), { part: "Range", film: "HDR10+", here: "HDR10", differs: true });
});

test("a picture sent as it is without its Dolby Vision layers is never said to be converted, nor blamed on the device", () => {
  const withoutLayers = { ...fourK, rangePreservation: "base-layer-preservation" };
  const leftOut = "This device doesn’t support all of this film’s HDR, so part of it is left out.";
  for (const why of [["range-not-played"], ["picture-not-played", "range-not-played"]]) {
    const direct = view({ ...asItIs, picture: withoutLayers, why });
    assert.equal(direct.summary, "Sent without part of the film’s HDR. Nothing is converted.");
    assert.deepEqual(direct.notes, []);
    assert.deepEqual(rowOf(direct.rows, "Picture"), { part: "Picture", film: "4K", here: "4K", differs: false });
    assert.deepEqual(rowOf(direct.rows, "Range"), { part: "Range", film: undefined, here: "HDR10", differs: false, why: leftOut });
  }
  // Named as Dolby Vision, the film's range shows beside what plays here.
  const named = view({ ...asItIs, picture: { ...withoutLayers, hdr: "dolby-vision" }, why: ["range-not-played"] });
  assert.equal(named.summary, "Sent without part of the film’s HDR. Nothing is converted.");
  assert.deepEqual(rowOf(named.rows, "Range"), { part: "Range", film: "Dolby Vision", here: "HDR10", differs: true, why: leftOut });
  // Repackaged as well, the summary says that, and Range still says what is left out.
  const repackaged = view(how({ picture: withoutLayers, why: ["range-not-played", "container-not-played"] }));
  assert.equal(repackaged.summary, "Repackaged for this device. Picture and sound play as they are.");
  assert.equal(rowOf(repackaged.rows, "Range")?.why, leftOut);
  // Re-encoded to the same base layer, the range this device does play isn't called unsupported.
  const reEncoded = view(how({ picture: { ...withoutLayers, sent: "re-encoded" }, why: ["picture-not-played", "range-not-played"] }));
  assert.equal(rowOf(reEncoded.rows, "Picture")?.why, "This device doesn’t support this film’s picture, so it’s converted.");
  assert.equal(rowOf(reEncoded.rows, "Range")?.why, undefined);
});

test("nothing is said to be lost only where the server says the range is kept, or the film is in standard range", () => {
  const summaryOf = (changes: Partial<How["picture"]>) => view({ ...asItIs, picture: { ...fourK, ...changes } }).summary;
  assert.equal(summaryOf({ rangePreservation: "full-preservation" }), "Playing as it is: nothing converted, nothing lost.");
  assert.equal(summaryOf({ hdr: "sdr", shown: "sdr" }), "Playing as it is: nothing converted, nothing lost.");
  for (const rangePreservation of [undefined, "unknown", "made-up", ""]) {
    assert.equal(summaryOf({ rangePreservation }), "Playing as it is: nothing converted.", rangePreservation);
  }
  // The server says the range was converted, whatever the names say.
  assert.equal(summaryOf({ rangePreservation: "range-conversion" }), "Converted to play on this device.");
});

test("a reason never says a part is converted where that part is sent as it is", () => {
  const picture = [
    "rendition-chosen", "picture-not-played", "size-not-played", "interlaced-not-played", "frame-rate-not-played", "failed-on-device",
    "picture-not-kept", "standard-range", "machines-too-slow",
  ];
  for (const code of [...picture, "sound-not-played"]) {
    const shown = view({ ...asItIs, why: [code] });
    assert.equal(shown.summary, "Converted to play on this device.", code);
    assert.deepEqual([...shown.notes, ...shown.rows.flatMap((row) => row.why ?? [])], [], code);
  }
});

test("another track sent as it is in place of a sound that didn't start isn't called converted", () => {
  const replaced = view({ ...asItIs, why: ["sound-did-not-start"] });
  assert.equal(replaced.summary, "Playing as it is: nothing converted.");
  // The answer names only the track that plays, never the one that didn't start, so the film's side stays empty.
  assert.deepEqual(rowOf(replaced.rows, "Sound"), {
    part: "Sound", film: undefined, here: "English 7.1, Dolby TrueHD Atmos", differs: false,
    why: "The sound didn’t start on this device, so another track plays.",
  });
});

test("an answer that gives reasons yet names no part converted never says nothing is converted", () => {
  const shown = view({ ...asItIs, why: ["container-not-played"] });
  assert.equal(shown.summary, "Converted to play on this device.");
  assert.deepEqual(shown.notes, ["This device can’t open this kind of file, so it’s repackaged as it plays."]);
});

test("empty names and sizes of nothing are left out, never shown", () => {
  const picture = { sent: "re-encoded", codec: "", width: 0, height: 0, hdr: "", shown: "", filmCodec: "", filmWidth: -1, filmHeight: 0 };
  const silent = track("", 0, { language: null });
  const shown = view(how({ picture, sound: { sent: "converted", codec: "", channels: 0, filmCodec: "", filmChannels: 0 } }), silent);
  assert.deepEqual(shown.rows, [{ part: "Subtitles", film: "English", here: "English", differs: false }]);
});

test("a sound with no language known is named by its channels and format alone", () => {
  const named = (film: Track) => rowOf(view(asItIs, film).rows, "Sound")?.here;
  assert.equal(named(track("dts", 6, { language: null })), "5.1, DTS");
  assert.equal(named(track("aac", 2, { language: "und" })), "Stereo, AAC");
  assert.equal(named(track("aac", null, { language: null })), "AAC");
});

test("a way the picture didn't play, sent without its parent, still says which way", () => {
  assert.equal(rowOf(view(how({ ...bothConverted, why: ["interlaced-not-played"] })).rows, "Picture")?.why, "This device doesn’t support interlaced pictures, so the picture is converted.");
  // A range reason for a film in standard range has no HDR to name, so the picture's general reason stands in.
  const standard = view(how({ picture: { ...bothConverted.picture, hdr: "sdr", shown: "sdr" }, why: ["picture-not-played", "range-not-played"] }));
  assert.equal(rowOf(standard.rows, "Picture")?.why, "This device doesn’t support this film’s picture, so it’s converted.");
  assert.equal(rowOf(standard.rows, "Range")?.why, undefined);
});

test("the Sound row names what plays here by what the server did to the film's track", () => {
  const sound = (changes: How["sound"], film: Track, why = ["sound-not-played"]) => rowOf(view(how({ sound: changes, why }), film).rows, "Sound");
  // Another format: the language and the channels delivered, never the format it becomes.
  assert.deepEqual(sound({ sent: "converted", codec: "aac", channels: 2, filmCodec: "dts", filmChannels: 8 }, track("dts", 8, { profile: "DTS-HD MA + DTS:X" })), {
    part: "Sound", film: "English 7.1, DTS:X", here: "English stereo", differs: true, why: "This device doesn’t support DTS:X, so the sound is converted.",
  });
  // The same format with fewer channels: the values show it, with no sentence.
  assert.deepEqual(sound({ sent: "converted", codec: "eac3", channels: 2, filmCodec: "eac3", filmChannels: 6 }, track("eac3", 6), ["sound-not-played", "fewer-channels"]), {
    part: "Sound", film: "English 5.1, Dolby Digital Plus", here: "English stereo, Dolby Digital Plus", differs: true,
  });
  // Only Atmos lost.
  assert.deepEqual(sound({ sent: "converted", codec: "truehd", channels: 8, filmCodec: "truehd", filmChannels: 8 }, atmos), {
    part: "Sound", film: "English 7.1, Dolby TrueHD Atmos", here: "English 7.1, Dolby TrueHD, without Atmos", differs: true,
    why: "This device doesn’t support Atmos, so it plays without Atmos.",
  });
  // A format the design doesn't name: no codec shows raw, and the reason says this track's format.
  assert.deepEqual(sound({ sent: "converted", codec: "aac", channels: 6, filmCodec: "made-up", filmChannels: 6 }, track("made-up", 6, { language: null })), {
    part: "Sound", film: "5.1", here: "5.1", differs: false,
    why: "This device doesn’t support this track’s format, so the sound is converted.",
  });
  // No delivered channels: the value here is left out, and nothing is judged.
  assert.deepEqual(sound({ sent: "converted" }, atmos, []), { part: "Sound", film: "English 7.1, Dolby TrueHD Atmos", here: undefined, differs: false });
  for (const channels of [0, -1]) {
    assert.equal(sound({ sent: "converted", codec: "aac", channels, filmCodec: "truehd", filmChannels: 8 }, atmos, [])?.here, undefined);
  }
});

test("an HDR film the device shows in standard range says so under Range; a change between HDR formats has no sentence", () => {
  const standard = view({ ...asItIs, picture: { ...fourK, shown: "sdr" } });
  assert.equal(standard.summary, "Sent as it is. This device changes the range.");
  assert.deepEqual(rowOf(standard.rows, "Range"), { part: "Range", film: "HDR10", here: "Standard range", differs: true, why: "This device doesn’t support HDR." });
  const plus = view({ ...asItIs, picture: { ...fourK, hdr: "hdr10-plus" } });
  assert.deepEqual(rowOf(plus.rows, "Range"), { part: "Range", film: "HDR10+", here: "HDR10", differs: true });
});

test("another version says why where the server says it wasn't ready, and that another version plays otherwise", () => {
  const fourKPicture = { codec: "hevc", width: 3840, height: 2160, hdr: "hdr10" };
  const hd = { codec: "h264", width: 1920, height: 1080, hdr: "sdr" };
  assert.equal(versionPlaying({ asked: "a", because: "not-ready" }, fourKPicture, hd), "Playing the 1080p version, because the 4K one isn’t ready yet.");
  assert.equal(versionPlaying({ asked: "a", because: "device-cannot-play" }, fourKPicture, hd), "Playing another version of this film.");
  assert.equal(versionPlaying({ asked: "a", because: "not-ready" }, null, hd), "Playing another version of this film.");
  assert.equal(versionPlaying({ asked: "a", because: "not-ready" }, hd, hd), "Playing another version of this film.");
  assert.equal(versionPlaying(null, fourKPicture, hd), undefined);
  // It shows under the summary, after any reason about the file.
  const shown = view(how({ why: ["container-not-played"] }), atmos, "Playing another version of this film.");
  assert.deepEqual(shown.notes, ["This device can’t open this kind of file, so it’s repackaged as it plays.", "Playing another version of this film."]);
});

test("how it plays names each picture by both its sides", () => {
  const narrow = { codec: "h264", width: 1440, height: 1080, hdr: "sdr" };
  const converted = view(how({ picture: { ...kept, sent: "re-encoded", width: 960, height: 720, filmWidth: 1440, filmHeight: 1080 } }));
  assert.deepEqual(rowOf(converted.rows, "Picture"), { part: "Picture", film: "1080p", here: "720p", differs: true });
  const smaller = { ...narrow, width: 960, height: 720 };
  assert.equal(versionPlaying({ asked: "a", because: "not-ready" }, narrow, smaller), "Playing the 720p version, because the 1080p one isn’t ready yet.");
});

test("a limit is named only where it changed what was sent, each part with its own cause", () => {
  const to720 = { ...fourK, sent: "re-encoded", width: 1280, height: 720, filmWidth: 3840, filmHeight: 2160, shown: "sdr" };
  const stereo = { sent: "converted", codec: "aac", channels: 2, filmCodec: "truehd", filmChannels: 8 };
  const limited = (changes: Partial<How>, limit: 720 | 360 = 720) => howItPlays({ how: how(changes), sound: atmos, subtitles: "English", limit });

  const picture = limited({ picture: to720, why: ["picture-limit", "standard-range"] });
  assert.equal(picture.summary, "Picture converted to fit your limit of 720p. Sound plays as it is.");
  assert.deepEqual(rowOf(picture.rows, "Picture"), { part: "Picture", film: "4K", here: "720p", differs: true, why: "Converted to fit your limit of 720p." });
  assert.equal(rowOf(picture.rows, "Range")?.why, "Converted to fit your limit.");

  const small = limited({ picture: { ...to720, width: 640, height: 268 }, why: ["picture-limit"] }, 360);
  assert.equal(rowOf(small.rows, "Picture")?.here, "360p");

  const sound = limited({ sound: stereo, why: ["picture-limit", "fewer-channels"] });
  assert.equal(sound.summary, "Sound converted to fit your limit. Picture plays as it is.");
  assert.equal(rowOf(sound.rows, "Sound")?.why, "Converted to fit your limit.");

  assert.equal(limited({ picture: to720, sound: stereo, why: ["picture-limit"] }).summary, "Picture and sound converted to fit your limit of 720p.");
  const either = limited({ picture: to720, sound: stereo, why: ["picture-limit", "sound-not-played"] });
  assert.equal(either.summary, "Picture converted to fit your limit of 720p. Sound converted for this device.");
  assert.equal(rowOf(either.rows, "Sound")?.why, "This device doesn’t support Dolby TrueHD, so the sound is converted.");

  // Under the limit and sent as it is, or only repackaged: nothing about the limit.
  assert.equal(limited({ why: [] }).summary, "Repackaged for this device. Picture and sound play as they are.");
  assert.equal(rowOf(limited({ why: ["data-cap"] }).rows, "Picture")?.why, undefined);
  // A smaller version sent as it is, where a larger one was passed over: nothing was converted.
  const passedOver = howItPlays({ how: how({ ...asItIs, why: ["picture-limit"] }), sound: atmos, subtitles: "English", limit: 720 });
  assert.equal(passedOver.summary, view(asItIs).summary);
  assert.deepEqual(passedOver.notes, []);
  assert.equal(passedOver.rows.some((row) => row.why?.includes("limit")), false);
});

test("an untouched Profile 7 film isn't said to lose nothing unless its enhancement layer is a minimal one", () => {
  const untouched = { ...kept, hdr: "dolby-vision", shown: "dolby-vision", sourceProfile: "7.6", deliveredProfile: "7.6" };
  const summaryOf = (enhancementLayer?: string) => view({ ...asItIs, picture: { ...untouched, enhancementLayer } }).summary;
  for (const layer of ["fel", "unknown", "made-up", undefined]) assert.equal(summaryOf(layer), "Playing as it is: nothing converted.", layer);
  assert.equal(summaryOf("mel"), "Playing as it is: nothing converted, nothing lost.");
});

// A Dolby Vision Profile 7 film sent as a stream with only its HDR10 picture.
const onlyHdr10 = { ...fourK, rangePreservation: "base-layer-preservation", sourceProfile: "7.6", deliveredProfile: "hdr10" };

test("a Dolby Vision film sent with only its HDR10 picture says its Dolby Vision was left out", () => {
  const shown = view(how({ picture: onlyHdr10, why: ["range-not-played"] }));
  assert.equal(shown.summary, "Sent without the film’s Dolby Vision. Sound plays as it is.");
  assert.deepEqual(rowOf(shown.rows, "Range"), {
    part: "Range", film: "Dolby Vision", here: "HDR10", differs: true,
    why: "This film’s Dolby Vision can’t be shown in full here, so it plays in HDR10.",
  });
  const sound = { sent: "converted", codec: "aac", channels: 2, filmCodec: "truehd", filmChannels: 8 };
  const summaryOf = (why: string[], limit?: 1080) => howItPlays({ how: how({ picture: onlyHdr10, sound, why }), sound: atmos, subtitles: "Off", limit }).summary;
  assert.equal(summaryOf(["sound-not-played"]), "Sent without the film’s Dolby Vision. Sound converted for this device.");
  assert.equal(summaryOf(["picture-limit"], 1080), "Sent without the film’s Dolby Vision. Sound converted to fit your limit.");
  assert.equal(howItPlays({ how: how({ picture: onlyHdr10 }), sound: undefined, subtitles: "Off" }).summary, "Sent without the film’s Dolby Vision.");
});

test("a Dolby Vision film re-encoded to HDR10 keeps the words for a re-encoded picture", () => {
  const shown = view(how({ picture: { ...onlyHdr10, sent: "re-encoded" }, why: ["picture-not-played"] }));
  assert.equal(shown.summary, "Picture converted for this device. Sound plays as it is.");
  assert.equal(rowOf(shown.rows, "Range")?.why, undefined);
});

function subtitle(id: string, language: string | null, marks: Partial<Track> = {}): Track {
  return track("subrip", null, { id, kind: "subtitle", language, text: true, ...marks });
}
const beside = (id: string, language: string | null) => subtitle(id, language, { codec: "dvd_subtitle", text: false, image: true, beside: true });
const copyOf = (id: string, language: string | null) => subtitle(`${id}-copy`, language, { derivedFrom: id });
const noteFor = (tracks: Track[]) => rowOf(howItPlays({ how: asItIs, sound: atmos, subtitles: "Off", tracks }).rows, "Subtitles")?.pictures;

test("picture subtitles this browser can’t show are named by language under Subtitles", () => {
  assert.equal(noteFor([beside("a", "fra"), beside("b", "fra")])?.sentence, "French subtitles are pictures, which this device can’t show.");
  assert.equal(noteFor([beside("a", "fra"), beside("b", "por-BR")])?.sentence, "French and Portuguese subtitles are pictures, which this device can’t show.");
  const three = noteFor([beside("a", "fra"), beside("b", "deu"), beside("c", "jpn")]);
  assert.equal(three?.sentence, "French, German and Japanese subtitles are pictures, which this device can’t show.");
  assert.equal(three?.names, "French, German and Japanese");
  assert.equal(three?.counted, "Subtitles in 3 languages are pictures, which this device can’t show.");
  assert.equal(three?.copies, undefined);
  const four = noteFor([beside("a", "fra"), beside("b", "deu"), beside("c", "jpn"), beside("d", "spa")]);
  assert.equal(four?.sentence, "Subtitles in 4 languages are pictures, which this device can’t show.");
  assert.equal(four?.names, undefined);
  assert.equal(noteFor([beside("a", "fra"), beside("b", null)])?.sentence, "Some subtitles are pictures, which this device can’t show.");
});

test("a language this browser shows some subtitles of is not named, and a text copy doesn’t count as one", () => {
  assert.equal(noteFor([beside("a", "fra"), subtitle("b", "fra")]), undefined);
  assert.equal(noteFor([subtitle("a", "eng", { codec: "hdmv_pgs_subtitle", text: false, image: true })]), undefined);
  assert.equal(noteFor([beside("a", "fra"), copyOf("a", "fra")])?.sentence, "French subtitles are pictures, which this device can’t show.");
});

test("text copies of picture subtitles that can’t show are said to be in the list", () => {
  const french = [beside("a", "fra"), copyOf("a", "fra")];
  const german = [beside("b", "deu"), copyOf("b", "deu")];
  assert.equal(noteFor(french)?.copies, "A text copy is in the list.");
  assert.equal(noteFor([...french, ...german])?.copies, "Text copies are in the list.");
  assert.equal(noteFor([...french, beside("c", "jpn")])?.copies, "Some have a text copy in the list.");
});

test("a converted picture with fewer channels and no other reason for the sound says so", () => {
  const picture = { ...fourK, sent: "re-encoded" };
  const surround = { sent: "converted", codec: "aac", channels: 6, filmCodec: "truehd", filmChannels: 8 };
  const why = (codes: string[], sound: How["sound"] = { ...surround, channels: 2 }, changes: Partial<How> = {}, limit?: 720) =>
    rowOf(howItPlays({ how: how({ picture, sound, why: codes, ...changes }), sound: atmos, subtitles: "English", limit }).rows, "Sound")?.why;

  assert.equal(why(["standard-range", "fewer-channels"]), "The converted picture comes with stereo sound.");
  assert.equal(why(["fewer-channels"], surround), "The converted picture comes with 5.1 sound.");
  // Another reason for the sound keeps its own words, or its silence.
  assert.equal(why(["picture-limit", "fewer-channels"], undefined, {}, 720), "Converted to fit your limit.");
  assert.equal(why(["sound-not-played", "fewer-channels"]), "This device doesn’t support Dolby TrueHD, so the sound is converted.");
  for (const other of ["data-cap", "stream-cannot-carry-sound", "picture-limit"]) assert.equal(why([other, "fewer-channels"]), undefined, other);
  // Not fewer than the film's own, not known, or no converted picture to blame.
  assert.equal(why(["fewer-channels"], { ...surround, channels: 8 }), undefined);
  assert.equal(why(["fewer-channels"], { sent: "converted" }), undefined);
  assert.equal(why(["fewer-channels"], undefined, { picture: fourK }), undefined);
});
