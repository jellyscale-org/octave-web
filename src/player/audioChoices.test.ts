import assert from "node:assert/strict";
import { test } from "node:test";
import type { How, Track, TrackDelivery } from "../contract/models.ts";
import { audioChoice, convertedNote, refusedSoundOf, type SessionAudio } from "./audioChoices.ts";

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

const atmosTrack = track("atmos", "truehd", 8, { atmos: true });

const asItIs: How = { as: "as-it-is", picture, sound: { sent: "as-it-is" }, container: { sent: "as-it-is" }, why: [] };

test("a converted sound gets a note only for what the viewer loses: channels, or only Atmos", () => {
  const trueHd = { filmCodec: "truehd", filmChannels: 8 };
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 6, ...trueHd }), undefined), "Plays in 5.1");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, ...trueHd }), undefined), "Plays in stereo");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 1, ...trueHd }), undefined), "Plays in mono");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 3, ...trueHd }), undefined), "Plays in 3 channels");
  // Another format with every channel kept loses nothing, so there is no note.
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, filmCodec: "ac3", filmChannels: 2 }), undefined), undefined);
  // Atmos is lost with a conversion; the channels, when they drop, are the note.
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 6, ...trueHd }), atmosTrack), "Plays in 5.1, without Atmos");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, ...trueHd }), atmosTrack), "Plays in stereo");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "eac3", channels: 8, ...trueHd }), atmosTrack), "Plays without Atmos");
  assert.equal(convertedNote(converted({ sent: "converted", codec: "truehd", channels: 8, ...trueHd }), atmosTrack), "Plays without Atmos");
  // With no name for the original format, the channels still show.
  assert.equal(convertedNote(converted({ sent: "converted", codec: "aac", channels: 2, filmChannels: 6 }, ["sound-not-played", "fewer-channels"]), undefined), "Plays in stereo");
  // A value the contract may add later counts as converted.
  assert.equal(convertedNote(converted({ sent: "made-up", codec: "aac", channels: 2, ...trueHd }), undefined), "Plays in stereo");
  assert.equal(convertedNote(asItIs, undefined), undefined);
  // The playing row in the column carries the same note.
  const dtsX = track("x", "dts", 8, { profile: "DTS-HD MA + DTS:X" });
  const fromDts = converted({ sent: "converted", codec: "aac", channels: 2, filmCodec: "dts", filmChannels: 8 });
  const playing: TrackDelivery[] = [{ trackId: "x", delivery: "in-stream", fileOrder: 0, reason: null }];
  assert.equal(audioChoice([dtsX], sessionAudio(playing, fromDts), () => undefined).rows[0]?.note, "Plays in stereo");
});

test("before a pick, a note follows what the browser says it plays", () => {
  // A format it plays with fewer channels than the track has.
  const aac = audioChoice([track("aac", "aac", 6, { default: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(aac.rows[0]?.note, "Plays in stereo");
  const sixOne = audioChoice([track("six", "aac", 7, { default: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(sixOne.rows[0]?.note, "Plays in stereo");
  // A format it plays in full, or doesn't play at all, loses nothing the note can name.
  const opus = audioChoice([track("opus", "opus", 6, { default: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(opus.rows[0]?.note, undefined);
  const dts = audioChoice([track("dts", "dts", 8, { default: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(dts.rows[0]?.note, undefined);
  // A track that is not the main one is converted once picked, and says nothing while nothing is lost.
  const other = audioChoice([track("main", "aac", 2, { default: true }), track("fr", "opus", 6)], sessionAudio([], asItIs), () => undefined);
  assert.equal(other.rows[1]?.note, undefined);
});

function sessionAudio(tracks: TrackDelivery[], how: How, refusedId?: string): SessionAudio {
  return { versionId: "version", tracks, how, plays: [{ codec: "aac", maxChannels: 2 }, { codec: "opus", maxChannels: 8 }], picks: true, refusedId };
}

const english = track("en", "eac3", 6, { default: true, original: true });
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
  assert.deepEqual(choice.rows.map((row) => row.label), ["English 5.1, Dolby Digital Plus, original", "French 5.1, Opus", "English stereo, DTS, commentary"]);
  const atmos = audioChoice([track("t", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: true })], sessionAudio([], asItIs), () => undefined);
  assert.equal(atmos.rows[0]?.label, "English 7.1, Dolby TrueHD Atmos");
  assert.deepEqual(choice.rows.map((row) => row.note), [undefined, "Couldn’t play on this device", undefined]);

  const picks: string[] = [];
  const picking = audioChoice([english, french, commentary], sessionAudio(sent, asItIs), (id) => picks.push(id));
  picking.choose("en");
  picking.choose("fr");
  assert.deepEqual(picks, ["fr"]);

  const unknown = audioChoice([english, french], sessionAudio([], asItIs), () => undefined);
  assert.equal(unknown.playingId, undefined);
  assert.equal(unknown.rows[1]?.note, undefined);
});

test("a note says Atmos exactly where the label does", () => {
  const atmos = track("atmos", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos" });
  const noAtmos = track("plain", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: false });
  const choice = audioChoice([track("main", "aac", 2, { default: true }), atmos, noAtmos], sessionAudio([], asItIs), () => undefined);
  assert.deepEqual(choice.rows.slice(1).map((row) => row.note), ["Plays without Atmos", undefined]);
  // A format the browser plays with fewer channels loses Atmos too, and the note says both from 5.1 up.
  const browser = { ...sessionAudio([], asItIs), plays: [{ codec: "eac3", maxChannels: 6 }] };
  const plus = audioChoice([track("plus", "eac3", 8, { atmos: true })], browser, () => undefined);
  assert.equal(plus.rows[0]?.note, "Plays in 5.1, without Atmos");
});

function labelOf(track: Track): string | undefined {
  return audioChoice([track], sessionAudio([], asItIs), () => undefined).rows[0]?.label;
}

test("a label names the format by its codec and profile, and adds Atmos only where the server or the profile says so", () => {
  assert.equal(labelOf(track("a", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: true })), "English 7.1, Dolby TrueHD Atmos");
  assert.equal(labelOf(track("b", "eac3", 6, { profile: "Dolby Digital Plus + Dolby Atmos", atmos: true })), "English 5.1, Dolby Digital Plus Atmos");
  assert.equal(labelOf(track("c", "dts", 8, { profile: "DTS-HD MA" })), "English 7.1, DTS-HD MA");
  assert.equal(labelOf(track("d", "dts", 8, { profile: "DTS-HD MA + DTS:X" })), "English 7.1, DTS:X");
  assert.equal(labelOf(track("d2", "dts", 8, { profile: "DTS:X" })), "English 7.1, DTS:X");
  assert.equal(labelOf(track("d3", "dts", 6, { profile: "DTS-HD HRA" })), "English 5.1, DTS-HD HRA");
  assert.equal(labelOf(track("d4", "dts", 7, { profile: "DTS-ES" })), "English 6.1, DTS");
  assert.equal(labelOf(track("e", "ac3", 6, { profile: "Dolby Digital" })), "English 5.1, Dolby Digital");
  // Dolby Digital EX only where the profile names it, never from 6.1 channels alone.
  assert.equal(labelOf(track("e2", "ac3", 7, { profile: "Dolby Digital EX" })), "English 6.1, Dolby Digital EX");
  assert.equal(labelOf(track("e3", "ac3", 7)), "English 6.1, Dolby Digital");
  // Neither the server nor the profile says Atmos, so the label makes no claim.
  assert.equal(labelOf(track("f", "truehd", 8, { profile: "Dolby TrueHD" })), "English 7.1, Dolby TrueHD");
  // With atmos left out, a profile that names Atmos says so; with atmos false, it never does.
  assert.equal(labelOf(track("f2", "eac3", 6, { profile: "Dolby Digital Plus + Dolby Atmos" })), "English 5.1, Dolby Digital Plus Atmos");
  assert.equal(labelOf(track("f3", "truehd", 8, { profile: "Dolby TrueHD + Dolby Atmos", atmos: false })), "English 7.1, Dolby TrueHD");
  // Only Dolby TrueHD and Dolby Digital Plus carry Atmos.
  assert.equal(labelOf(track("f4", "dts", 8, { profile: "DTS-HD MA", atmos: true })), "English 7.1, DTS-HD MA");
  // Every other format the design names, and none for a codec it doesn't, so no codec id shows raw.
  const others: [string, string][] = [["flac", "FLAC"], ["opus", "Opus"], ["alac", "ALAC"], ["mp3", "MP3"], ["vorbis", "Vorbis"], ["pcm_s24le", "PCM"]];
  for (const [codec, format] of others) assert.equal(labelOf(track(codec, codec, 2)), `English stereo, ${format}`);
  assert.equal(labelOf(track("future", "mpegh_3d_audio", 6, { language: "ger" })), "German 5.1");
  // A profile the design doesn't name, and a title that says Atmos, add nothing.
  assert.equal(labelOf(track("g", "dts", 6, { profile: "DTS 96/24", title: "English Atmos" })), "English 5.1, DTS");
  // A track's purpose follows its format.
  assert.equal(labelOf(track("i", "ac3", 2, { commentary: true })), "English stereo, Dolby Digital, commentary");
  assert.equal(labelOf(track("j", "ac3", 2, { audioDescription: true })), "English stereo, Dolby Digital, audio description");
  assert.equal(labelOf(track("k", "ac3", 2, { hearingImpaired: true })), "English stereo, Dolby Digital, for hard of hearing");
});

test("every audio purpose shows in order after the format", () => {
  assert.equal(labelOf(track("l", "ac3", 2, { audioDescription: true, hearingImpaired: true })), "English stereo, Dolby Digital, audio description, for hard of hearing");
  assert.equal(labelOf(track("m", "ac3", 2, { default: true, audioDescription: true, hearingImpaired: true, commentary: true })), "English stereo, Dolby Digital, audio description, for hard of hearing, commentary");
  assert.equal(labelOf(track("n", "ac3", 2, { commentary: true, hearingImpaired: true })), "English stereo, Dolby Digital, for hard of hearing, commentary");
});

function labelsOf(...tracks: Track[]): string[] {
  return audioChoice(tracks, sessionAudio([], asItIs), () => undefined).rows.map((row) => row.label);
}

const frenchDub = track("fr", "opus", 6, { language: "fra" });

test("a sound is called original only where the server says it is, never for being the file's default", () => {
  const dub = track("en", "aac", 6, { default: true });
  const japanese = track("ja", "aac", 6, { language: "jpn", original: true });
  assert.deepEqual(labelsOf(dub, japanese), ["English 5.1, AAC", "Japanese 5.1, AAC, original"]);
  assert.deepEqual(labelsOf({ ...dub, original: false }, frenchDub), ["English 5.1, AAC", "French 5.1, Opus"]);
});

test("two ordinary original sounds both say so", () => {
  const sevenOne = track("a", "truehd", 8, { original: true });
  const stereo = track("b", "ac3", 2, { original: true });
  assert.deepEqual(labelsOf(sevenOne, stereo, frenchDub), ["English 7.1, Dolby TrueHD, original", "English stereo, Dolby Digital, original", "French 5.1, Opus"]);
});

test("an original sound says nothing where there is no other language to tell it from", () => {
  const english = track("en", "aac", 6, { language: "eng-US", original: true });
  assert.deepEqual(labelsOf(english), ["English 5.1, AAC"]);
  // A region is the same language, and a track with no language or an undetermined one may be it too.
  assert.equal(labelsOf(english, track("und", "aac", 2, { language: "und" }))[0], "English 5.1, AAC");
  assert.deepEqual(labelsOf(english, track("gb", "aac", 2, { language: "eng-GB" })), ["American English 5.1, AAC", "British English stereo, AAC"]);
  assert.deepEqual(labelsOf(english, track("none", "aac", 2, { language: null })), ["English 5.1, AAC", "Unknown language stereo, AAC"]);
});

test("a commentary, description or hard of hearing sound in another language is no dub to tell the original from", () => {
  for (const purpose of [{ commentary: true }, { audioDescription: true }, { hearingImpaired: true }]) {
    const japanese = track("ja", "aac", 6, { language: "jpn", original: true });
    assert.equal(labelsOf(japanese, track("en", "aac", 2, purpose))[0], "Japanese 5.1, AAC");
  }
});

test("a commentary, description or hard of hearing sound keeps its own word, even when the server says original", () => {
  for (const purpose of [{ commentary: true }, { audioDescription: true }, { hearingImpaired: true }]) {
    const labels = labelsOf(track("en", "aac", 2, { original: true, ...purpose }), frenchDub);
    assert.equal(labels[0]?.includes("original"), false, labels[0]);
  }
});

test("sounds named alike are still told apart where neither is called original", () => {
  assert.deepEqual(labelsOf(track("a", "aac", 6, { default: true }), track("b", "aac", 6), frenchDub), ["English 5.1, AAC", "English 5.1 (2), AAC", "French 5.1, Opus"]);
});

test("a sound is not said to have failed when one of the same name plays, though only its own version calls it original", () => {
  const first = [track("en", "aac", 6, { original: true }), frenchDub];
  const other = [track("other-en", "aac", 6, { original: true })];
  const sent: TrackDelivery[] = [{ trackId: "other-en", delivery: "in-stream", fileOrder: 0, reason: null }];
  assert.equal(refusedSoundOf([first, other], other, sessionAudio(sent, asItIs, "en")), undefined);
});

test("a sound that couldn't play is told with the one playing instead, where the answer names it", () => {
  const sounds = [track("en", "aac", 6, { default: true, original: true }), track("fr", "opus", 6, { language: "fra" })];
  const sent = (trackId: string): TrackDelivery[] => [{ trackId, delivery: "in-stream", fileOrder: 0, reason: null }];
  const refused = (audio: SessionAudio) => refusedSoundOf([sounds], sounds, audio);

  assert.deepEqual(refused(sessionAudio(sent("en"), asItIs, "fr")), { id: "fr", picked: "French 5.1, Opus", previous: "English 5.1, AAC, original", asking: false });
  assert.deepEqual(refused(sessionAudio([], asItIs, "fr")), { id: "fr", picked: "French 5.1, Opus", previous: undefined, asking: false });
  assert.equal(refused({ ...sessionAudio([], asItIs, "fr"), asking: true })?.asking, true);
  assert.equal(refused(sessionAudio(sent("en"), asItIs)), undefined);
});

test("a sound that plays after all is not said to have failed, by a notice or by its row", () => {
  const sent: TrackDelivery[] = [{ trackId: "fr", delivery: "in-stream", fileOrder: 0, reason: null }];
  const sounds = [track("fr", "opus", 6, { language: "fra" })];
  const audio = sessionAudio(sent, asItIs, "fr");
  assert.equal(refusedSoundOf([sounds], sounds, audio), undefined);
  assert.equal(audioChoice(sounds, audio, () => undefined).rows[0]?.note, undefined);
});

test("a sound that failed is named from its own version when the film plays on in another, unless that plays one of the same name", () => {
  const first = [track("en", "aac", 6, { default: true, original: true }), track("fr", "opus", 6, { language: "fra" })];
  const other = [track("other-en", "aac", 6, { default: true, original: true })];
  const sent: TrackDelivery[] = [{ trackId: "other-en", delivery: "in-stream", fileOrder: 0, reason: null }];
  assert.deepEqual(refusedSoundOf([first, other], other, sessionAudio(sent, asItIs, "fr")), { id: "fr", picked: "French 5.1, Opus", previous: "English 5.1, AAC", asking: false });
  assert.equal(refusedSoundOf([first, other], other, sessionAudio(sent, asItIs, "en")), undefined);
});
