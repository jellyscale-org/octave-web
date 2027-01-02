import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decodeContinueWatching, decodeFilmDetails, decodePlayabilityAnswer, decodePlayback, decodePlaybackDelivery, decodeRefusal } from "./answers.ts";

interface ContractDocument {
  paths: Record<string, {
    get: { responses: Record<string, { content?: { "application/json"?: { example?: unknown; examples?: Record<string, { value: unknown }> } } }> };
  }>;
}

const contract: ContractDocument = JSON.parse(readFileSync(new URL("../../spec/contract/contract.json", import.meta.url), "utf8"));
const film = contract.paths["/api/{version}/titles/{titleId}"]?.get.responses["200"]?.content?.["application/json"]?.examples?.film?.value;
assert.ok(film && typeof film === "object", "the contract has a film example");

const widePicture = { link: "/api/stream/v1/pictures/one/wide/abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzab", width: 3840, height: 2160, lettering: false };

test("a film's wide picture is decoded from a server answer", () => {
  const decoded = decodeFilmDetails({ ...film, widePicture });
  assert.deepEqual(decoded.widePicture, widePicture);
});

test("a malformed wide picture is refused", () => {
  assert.throws(() => decodeFilmDetails({ ...film, widePicture: { ...widePicture, link: 7 } }));
});

const continueWatching = contract.paths["/api/{version}/continue-watching"]?.get.responses["200"]?.content?.["application/json"]?.example;

test("the contract's Continue watching decodes a film's place and a show's next episode, with a length not known", () => {
  const list = decodeContinueWatching(continueWatching);
  assert.equal(list.next, null);
  assert.equal(list.entries[0]?.film?.name, "The Quiet Coast");
  assert.deepEqual([list.entries[0]?.positionMs, list.entries[0]?.lengthMs], [3_120_000, 6_840_000]);
  assert.equal(list.entries[1]?.show?.name, "The Harbour");
  assert.equal(list.entries[1]?.episode?.number, 4);
  assert.deepEqual([list.entries[1]?.positionMs, list.entries[1]?.lengthMs], [0, null]);
});

test("a Continue watching entry whose place isn't a whole number of milliseconds is refused", () => {
  const entries = [{ film: { id: "film", label: null, name: "Film", poster: null, widePicture: null, year: 2000 }, positionMs: 1.5, lengthMs: 60_000 }];
  assert.throws(() => decodeContinueWatching({ entries, next: null }));
});

// The shape of the contract's answer for a film whose sounds come apart from its picture: a sound that can switch names
// its place in the stream, and one that needs a new Play names none.
const separatePlayback = {
  id: "playback", titleId: "title", versionId: "version", chosen: null, delivery: "hls",
  link: "/api/stream/v1/playbacks/secret/main.m3u8", mimeType: "application/vnd.apple.mpegurl",
  lengthMs: 30_000, fileStartMs: 0, startMs: 0, streamStartMs: 0, reportEveryMs: 10_000, endsAfterSilenceMs: 120_000,
  how: { as: "converted", picture: { sent: "as-it-is", codec: "h264", width: 1920, height: 1080, hdr: "sdr", shown: "sdr" }, sound: { sent: "converted" }, why: [] },
  selectedAudioTrackId: "sound.0",
  audio: [
    {
      trackId: "sound.0", delivery: "separate-stream", fileOrder: null, reason: null,
      hlsRenditions: [{ hlsRenditionId: "sound.0", groupId: "audio-aac", name: "English (Stereo)", codec: "aac", channels: 2 }],
    },
    { trackId: "sound.1", delivery: "unavailable", fileOrder: null, reason: "not-yet" },
  ],
  subtitles: [],
};

test("a sound in a stream of its own keeps the names its stream has for it", () => {
  const [sent, later] = decodePlayback(separatePlayback).audio;

  assert.deepEqual(sent?.hlsRenditions, separatePlayback.audio[0]?.hlsRenditions);
  assert.equal(later && "hlsRenditions" in later, false);
});

test("what became of the subtitle wishes is read from Play and from what a playback delivers now", () => {
  const subtitleWishes = { language: "not-delivered", languageTrackId: "sub.1", signs: "shown", signsTrackId: "sub.2" };
  const { versionId, how } = separatePlayback;
  const delivered = { revision: 1, versionId, how, selectedAudioTrackId: "sound.0", selectedSubtitleTrackId: "sub.2" };
  assert.deepEqual(decodePlayback({ ...separatePlayback, subtitleWishes }).subtitleWishes, subtitleWishes);
  assert.deepEqual(decodePlaybackDelivery({ ...delivered, subtitleWishes }).subtitleWishes, subtitleWishes);
  assert.equal("subtitleWishes" in decodePlayback(separatePlayback), false);
  assert.equal("subtitleWishes" in decodePlaybackDelivery(delivered), false);
});

test("what became of the kept choice is read from Play and from what Play would use, a word this release doesn't know included", () => {
  const keptChoice = { audio: "not-delivered", audioTrackId: "sound.1", subtitles: "a-newer-word" };
  const wouldPlay = { versionId: "version", selectedAudioTrackId: "sound.0", keptChoice };
  assert.deepEqual(decodePlayback({ ...separatePlayback, keptChoice }).keptChoice, keptChoice);
  assert.equal("keptChoice" in decodePlayback(separatePlayback), false);
  assert.deepEqual(decodePlayabilityAnswer({ versions: [], wouldPlay }), { versions: [], wouldPlay });
  assert.deepEqual(decodePlayabilityAnswer({ versions: [] }), { versions: [] });
});

test("a refusal says what the film plays without, where the server names it", () => {
  const body = { service: "jellyscale", reason: "picture-limit-not-met", action: "choose-another", playsWithout: ["maxPicture"] };
  assert.deepEqual(decodeRefusal(body).playsWithout, ["maxPicture"]);
  assert.equal("playsWithout" in decodeRefusal({ ...body, playsWithout: undefined }), false);
  assert.equal("playsWithout" in decodeRefusal({ ...body, playsWithout: "maxPicture" }), false);
});

test("what Play says of a film's Dolby Vision is kept", () => {
  const picture = { ...separatePlayback.how.picture, sourceProfile: "7.6", enhancementLayer: "fel", deliveredProfile: "hdr10" };
  const how = { ...separatePlayback.how, picture };
  assert.deepEqual(decodePlayback({ ...separatePlayback, how }).how.picture, picture);
});
