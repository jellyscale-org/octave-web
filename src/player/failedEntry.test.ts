import assert from "node:assert/strict";
import { test } from "node:test";
import type { How } from "../contract/answers.ts";
import type { CannotPlay } from "../contract/models.ts";
import { pictureStreamTypes } from "./videoCapabilities.ts";
import { forgetTracks, soundFailed } from "./failedEntry.ts";

function howWith(sound: string, picture: string): How {
  return {
    as: "converted",
    picture: { sent: "as-it-is", codec: picture, width: 1920, height: 1080, hdr: "sdr", shown: "sdr" },
    sound: { sent: "as-it-is", codec: sound },
    why: [],
  };
}

// Every sound a stream carries is pinned as the failure when the browser refuses its type alone.
test("a sound is the failed part when the browser refuses it and takes the picture, for each sound a stream carries", () => {
  const types: Record<string, string> = {
    aac: 'audio/mp4; codecs="mp4a.40.2"',
    opus: 'audio/mp4; codecs="opus"',
    flac: 'audio/mp4; codecs="flac"',
    ac3: 'audio/mp4; codecs="ac-3"',
    eac3: 'audio/mp4; codecs="ec-3"',
  };
  for (const [codec, type] of Object.entries(types)) {
    assert.equal(soundFailed(howWith(codec, "h264"), (asked) => asked !== type), true, codec);
  }
});

test("a picture of each codec a stream carries is taken only when every type of it is", () => {
  for (const codec of ["h264", "hevc", "vp9", "av1"]) {
    const how = howWith("flac", codec);
    const soundRefused = (type: string) => !type.startsWith("audio/");
    assert.equal(soundFailed(how, soundRefused), true, codec);
    for (const refused of pictureStreamTypes(codec)) {
      assert.equal(soundFailed(how, (type) => soundRefused(type) && type !== refused), false, `${codec} ${refused}`);
    }
  }
});

test("no sound is blamed where no codec is named, none maps, or the browser says nothing", () => {
  const refuse = (type: string) => !type.startsWith("audio/");
  assert.equal(soundFailed({ ...howWith("flac", "h264"), sound: { sent: "as-it-is" } }, refuse), false);
  assert.equal(soundFailed(howWith("mp3", "h264"), refuse), false);
  assert.equal(soundFailed(howWith("flac", "mpeg2video"), refuse), false);
  assert.equal(soundFailed(howWith("flac", "h264"), () => { throw new Error("no answer"); }), false);
});

test("forgetting a version's tracks keeps its version entry and every other version's", () => {
  const list: CannotPlay[] = [
    { versionId: "a", trackId: "english" },
    { versionId: "a", trackId: null },
    { versionId: "b", trackId: "english" },
  ];
  const same = list;
  forgetTracks(list, "a");
  assert.equal(list, same);
  assert.deepEqual(list, [{ versionId: "a", trackId: null }, { versionId: "b", trackId: "english" }]);
});
