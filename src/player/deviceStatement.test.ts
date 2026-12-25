import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePlayback } from "../contract/answers.ts";
import type { DeviceStatement } from "../contract/models.ts";
import { browserDecodes, deviceStatement, forServer, readStatement } from "./deviceStatement.ts";
import { hasMediaSource } from "./engine.ts";

// A browser that answers canPlayType from the given table, and "" for any type not in it.
function containersFor(answers: Record<string, string>) {
  const report = {
    canPlayType: (type: string) => answers[type] ?? "",
    decodes: () => Promise.resolve(false),
    displayShowsHdr: false,
    mediaSource: false,
  };
  return readStatement(report).then((statement) => statement.file?.containers);
}

// A browser that decodes the given types in a file, and through Media Source Extensions only what `overMediaSource` allows.
const h264AndAac = ['video/mp4; codecs="avc1.640034"', 'audio/mp4; codecs="mp4a.40.2"'];

function deliveriesFor(
  mediaSource: boolean,
  overMediaSource: (configuration: MediaDecodingConfiguration) => boolean,
  types = h264AndAac,
  takesStreamLists = false,
) {
  const report = {
    canPlayType: () => "maybe",
    decodes: (configuration: MediaDecodingConfiguration) => {
      if (configuration.type === "file") {
        const type = configuration.video?.contentType ?? configuration.audio?.contentType ?? "";
        return Promise.resolve(types.includes(type));
      }
      return Promise.resolve(overMediaSource(configuration));
    },
    displayShowsHdr: false,
    mediaSource,
  };
  return readStatement(report).then((statement) => forServer(statement, takesStreamLists).delivery);
}

// Media Source Extensions that decode H.264 and AAC, as Chrome's decode no MP3 in MP4 and none decode Vorbis in it.
const mediaSourceTypes = h264AndAac;
const fromMediaSource = (configuration: MediaDecodingConfiguration) =>
  mediaSourceTypes.includes(configuration.video?.contentType ?? configuration.audio?.contentType ?? "");

test("a browser whose Media Source Extensions decode all it plays as a file also takes converted streams", async () => {
  assert.deepEqual(await deliveriesFor(true, fromMediaSource), ["file", "hls"]);
});

test("a browser without Media Source Extensions takes only whole files", async () => {
  assert.deepEqual(await deliveriesFor(false, fromMediaSource), ["file"]);
});

const stereoOnly = (configuration: MediaDecodingConfiguration) => fromMediaSource(configuration) && (configuration.audio === undefined || configuration.audio.channels === "2");

test("a browser whose Media Source Extensions decode less than a file takes only whole files from a server that reads one list for both", async () => {
  assert.deepEqual(await deliveriesFor(true, stereoOnly), ["file"]);
});

test("a browser whose Media Source Extensions decode less than a file takes converted streams from a server that takes their own lists", async () => {
  assert.deepEqual(await deliveriesFor(true, stereoOnly, h264AndAac, true), ["file", "hls"]);
});

test("a browser whose Media Source Extensions decode no picture takes only whole files, whatever the server takes", async () => {
  const soundOnly = (configuration: MediaDecodingConfiguration) => configuration.video === undefined && fromMediaSource(configuration);
  assert.deepEqual(await deliveriesFor(true, soundOnly, h264AndAac, true), ["file"]);
});

test("a browser with Managed Media Source alone, as Safari on iPhone has, counts as having Media Source Extensions", () => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: { ManagedMediaSource: class {} } });
  try {
    assert.equal(hasMediaSource(), true);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});

// Safari, modeled from WebKit's source and Apple's and MDN's pages rather than read from a device: it answers "" for
// Matroska, answers "file" questions from its file player and "media-source" ones from its Media Source Extensions,
// which may decode less. Which sound a real Safari leaves out is unproven, so FLAC stands for any.
const safariFiles = ['video/mp4; codecs="avc1.640034"', 'video/mp4; codecs="hvc1.1.6.L153.B0"', 'audio/mp4; codecs="mp4a.40.2"', 'audio/mp4; codecs="flac"', 'audio/mp4; codecs="ec-3"'];

function safari(overMediaSource: readonly string[]) {
  return readStatement({
    canPlayType: (type) => (type === "video/x-matroska" ? "" : "maybe"),
    decodes: (configuration) => {
      const type = configuration.video?.contentType ?? configuration.audio?.contentType ?? "";
      return Promise.resolve((configuration.type === "file" ? safariFiles : overMediaSource).includes(type));
    },
    displayShowsHdr: false,
    mediaSource: true,
  });
}

const codecs = (list: readonly { codec: string }[] | undefined) => (list ?? []).map((entry) => entry.codec);

test("Safari on iPhone, whose streams decode less than its files, states streams with their own lists and no Matroska", async () => {
  const statement = await safari(safariFiles.filter((type) => !type.includes("flac")));

  assert.deepEqual(statement.file?.containers, ["mp4", "mov", "webm"]);
  assert.deepEqual(statement.delivery, ["file", "hls"]);
  // A 1080p H.264 High film with AAC sound can be sent as a stream; its FLAC can't be kept in one.
  assert.deepEqual(codecs(statement.hls?.video), ["h264", "hevc"]);
  assert.deepEqual(codecs(statement.hls?.audio), ["aac", "eac3"]);
  assert.deepEqual(codecs(statement.audio), ["aac", "flac", "eac3"]);
  assert.deepEqual(forServer(statement, true), statement);
});

test("Safari on iPhone states whole files alone to a server that doesn't take a stream's own lists", async () => {
  const statement = forServer(await safari(safariFiles.filter((type) => !type.includes("flac"))), false);

  assert.deepEqual(statement.delivery, ["file"]);
  assert.equal(statement.hls, undefined);
});

test("every statement takes picture subtitles as cues, and still takes text subtitles as WebVTT", async () => {
  const statement = await safari(safariFiles.filter((type) => !type.includes("flac")));
  const taken = { externalText: ["webvtt"], externalBitmap: ["bitmap-cues-png"] };

  assert.deepEqual(statement.subtitles, taken);
  // The statement a server without a stream's own lists reads keeps them too.
  assert.deepEqual(forServer(statement, false).subtitles, taken);
});

test("Safari on macOS, whose streams decode all its files do, states streams with no lists of their own", async () => {
  const statement = await safari(safariFiles);

  assert.deepEqual(statement.file?.containers, ["mp4", "mov", "webm"]);
  assert.deepEqual(statement.delivery, ["file", "hls"]);
  assert.equal(statement.hls, undefined);
});

test("a picture Safari decodes neither from a file nor in a stream is stated by neither", async () => {
  const statement = await safari(safariFiles);

  assert.equal(codecs(statement.video).includes("av1"), false);
  assert.equal(codecs(statement.hls?.video ?? statement.video).includes("av1"), false);
});

test("MP3 and Vorbis, which a browser plays as a file, don't keep it from taking converted streams", async () => {
  const filePlays = [...h264AndAac, "audio/mpeg", 'audio/webm; codecs="vorbis"'];
  assert.deepEqual(await deliveriesFor(true, fromMediaSource, filePlays), ["file", "hls"]);
});

test("a browser that plays WebM but not Matroska lists webm and not mkv", async () => {
  const containers = await containersFor({ "video/mp4": "maybe", "video/webm": "maybe", "video/x-matroska": "" });

  assert.deepEqual(containers, ["mp4", "webm"]);
});

test("a browser that plays QuickTime lists mov, whether it says maybe or probably", async () => {
  assert.deepEqual(await containersFor({ "video/quicktime": "maybe" }), ["mov"]);
  assert.deepEqual(await containersFor({ "video/quicktime": "probably" }), ["mov"]);
});

// The largest picture the statement asks about, and the sizes the smooth rule splits at.
const uhdAtSixty: MediaDecodingConfiguration = {
  type: "file",
  video: { contentType: 'video/mp4; codecs="avc1.640034"', width: 3840, height: 2160, bitrate: 40_000_000, framerate: 60 },
};
const fullHdAtSixty: MediaDecodingConfiguration = {
  type: "file",
  video: { contentType: 'video/mp4; codecs="avc1.640034"', width: 1920, height: 1080, bitrate: 20_000_000, framerate: 60 },
};
const hdAtSixty: MediaDecodingConfiguration = {
  type: "file",
  video: { contentType: 'video/mp4; codecs="avc1.640034"', width: 1280, height: 720, bitrate: 8_000_000, framerate: 60 },
};

// The answer a browser gives, with `smooth` optional so an engine that leaves it out can be tested.
type DecodingAnswer = Pick<MediaCapabilitiesDecodingInfo, "supported" | "powerEfficient" | "keySystemAccess"> & { smooth?: boolean };

// Runs as a browser whose decodingInfo answers as given, then puts the real one back.
async function withDecodingInfo(answer: DecodingAnswer, run: () => Promise<void>): Promise<void> {
  Object.defineProperty(globalThis.navigator, "mediaCapabilities", {
    configurable: true,
    value: { decodingInfo: () => Promise.resolve(answer) },
  });
  try {
    await run();
  } finally {
    Reflect.deleteProperty(globalThis.navigator, "mediaCapabilities");
  }
}

const decodingInfo = { powerEfficient: false, keySystemAccess: null };

test("a 4K 60 fps picture the browser decodes but would drop frames in is not stated as one it plays", async () => {
  await withDecodingInfo({ ...decodingInfo, supported: true, smooth: false }, async () => {
    assert.equal(await browserDecodes(uhdAtSixty), false);
  });
});

test("a 4K 60 fps picture the browser decodes smoothly is stated as one it plays", async () => {
  await withDecodingInfo({ ...decodingInfo, supported: true, smooth: true }, async () => {
    assert.equal(await browserDecodes(uhdAtSixty), true);
  });
});

// Chrome can call a 1080p or smaller picture not smooth while it plays it with almost no dropped frames.
const withoutSmooth = { ...decodingInfo, supported: true, smooth: false };

test("a 1080p 60 fps picture the browser decodes but doesn't call smooth is stated at the boundary", async () => {
  await withDecodingInfo(withoutSmooth, async () => {
    assert.equal(await browserDecodes(fullHdAtSixty), true);
  });
});

test("a 720p 60 fps picture the browser decodes but doesn't call smooth is stated", async () => {
  await withDecodingInfo(withoutSmooth, async () => {
    assert.equal(await browserDecodes(hdAtSixty), true);
  });
});

test("a 4K picture with no smooth field is stated, as the missing answer is not a refusal", async () => {
  await withDecodingInfo({ ...decodingInfo, supported: true }, async () => {
    assert.equal(await browserDecodes(uhdAtSixty), true);
  });
});

test("a browser that plays every container lists each one", async () => {
  const containers = await containersFor({ "video/mp4": "probably", "video/quicktime": "maybe", "video/x-matroska": "maybe", "video/webm": "probably" });

  assert.deepEqual(containers, ["mp4", "mov", "mkv", "webm"]);
});

test("a browser that can play none of the containers lists none", async () => {
  assert.deepEqual(await containersFor({}), []);
});

test("a playback of a kind the app has never heard of is read without failing", () => {
  const playback = decodePlayback({
    id: "playback", titleId: "film", versionId: "version", chosen: null, delivery: "file",
    link: "/api/stream/version/playbacks/secret/film.newkind", mimeType: "video/x-new-kind",
    lengthMs: 1_000, fileStartMs: 0, startMs: 0,
    how: { as: "as-it-is", picture: { sent: "as-it-is", codec: "vp9", width: 320, height: 180, hdr: "sdr", shown: "sdr" }, sound: { sent: "as-it-is" }, container: { sent: "as-it-is" }, why: [] },
    audio: [], subtitles: [], reportEveryMs: 10_000, endsAfterSilenceMs: 120_000,
  });

  assert.equal(playback.mimeType, "video/x-new-kind");
  assert.equal(playback.link, "/api/stream/version/playbacks/secret/film.newkind");
});

// A browser whose display starts on SDR and can be moved to HDR while the app runs, which answers every decode.
function fakeBrowser() {
  const listeners: (() => void)[] = [];
  const display = {
    matches: false,
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
  };
  const asked: string[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { matchMedia: () => display },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => ({ canPlayType: (type: string) => (type === "video/mp4" ? "maybe" : "") }) },
  });
  Object.defineProperty(globalThis.navigator, "mediaCapabilities", {
    configurable: true,
    value: {
      decodingInfo: (configuration: MediaDecodingConfiguration) => {
        asked.push(JSON.stringify(configuration));
        return Promise.resolve({ supported: true, smooth: true, powerEfficient: false, keySystemAccess: null });
      },
    },
  });
  return {
    showHdr() {
      display.matches = true;
      listeners.forEach((listener) => listener());
    },
    asked,
    // The Node test environment has none of these of its own, so removing them puts the globals back.
    restore() {
      Reflect.deleteProperty(globalThis, "window");
      Reflect.deleteProperty(globalThis, "document");
      Reflect.deleteProperty(globalThis.navigator, "mediaCapabilities");
    },
  };
}

function rangesOf(statement: DeviceStatement, codec: string, profile: string): readonly string[] {
  const picture = (statement.video ?? []).find((entry) => entry.codec === codec && entry.profiles.includes(profile));
  assert.notEqual(picture, undefined);
  return picture?.ranges ?? [];
}

test("a display moved to HDR between two statements is read again, and the decode answers are kept", async () => {
  const browser = fakeBrowser();
  try {
    const sdr = await deviceStatement([]);

    browser.showHdr();
    const hdr = await deviceStatement([]);

    assert.deepEqual(rangesOf(sdr, "hevc", "main-10"), ["sdr"]);
    assert.deepEqual(rangesOf(hdr, "hevc", "main-10"), ["sdr", "hdr10", "hlg"]);
    // What the browser decodes is asked about once, however many statements are built.
    assert.equal(new Set(browser.asked).size, browser.asked.length);
  } finally {
    browser.restore();
  }
});
