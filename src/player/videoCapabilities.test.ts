import assert from "node:assert/strict";
import { test } from "node:test";
import { readStatement } from "./deviceStatement.ts";

// A picture the browser is asked about: the level its type names, the size, the frame rate and the HDR transfer function.
interface Asked {
  readonly level: number;
  readonly width: number;
  readonly height: number;
  readonly framerate: number;
  readonly transfer: string | undefined;
}

// The levels of H.264 High and of HEVC Main 10 by the codec strings the statement asks about; no other picture is shown.
const h264High: Record<string, number> = { "avc1.640034": 52, "avc1.640033": 51, "avc1.64002A": 42, "avc1.640029": 41 };
const hevcMain10: Record<string, number> = { "hvc1.2.4.L153.B0": 153, "hvc1.2.4.L150.B0": 150, "hvc1.2.4.L123.B0": 123 };

function levelOf(contentType: string, codec: "h264" | "hevc"): number | undefined {
  const named = /codecs="([^"]+)"/.exec(contentType)?.[1] ?? "";
  return (codec === "h264" ? h264High : hevcMain10)[named];
}

// A browser that shows the H.264 High and HEVC Main 10 pictures `shows` allows, and says what it was asked and showed.
function browser(shows: (picture: Asked) => boolean, displayShowsHdr = false) {
  const showed: Asked[] = [];
  const asked: Asked[] = [];
  const statement = readStatement({
    canPlayType: () => "maybe",
    decodes: (configuration) => {
      const video = configuration.video;
      if (video === undefined) return Promise.resolve(false);
      const level = levelOf(video.contentType, "h264") ?? levelOf(video.contentType, "hevc");
      if (level === undefined) return Promise.resolve(false);
      const picture = { level, width: video.width, height: video.height, framerate: video.framerate, transfer: video.transferFunction };
      asked.push(picture);
      const answer = shows(picture);
      if (answer) showed.push(picture);
      return Promise.resolve(answer);
    },
    displayShowsHdr,
    mediaSource: false,
  });
  return { statement, showed, asked };
}

const corner = (entry: { maxLevel: number; maxWidth: number; maxHeight: number; maxFrameRate: number }) =>
  [entry.maxLevel, entry.maxWidth, entry.maxHeight, entry.maxFrameRate];

async function stated(codec: string, profile: string, shows: (picture: Asked) => boolean, displayShowsHdr = false) {
  const { statement, showed } = browser(shows, displayShowsHdr);
  const entries = ((await statement).video ?? []).filter((entry) => entry.codec === codec && entry.profiles.includes(profile));
  return { entries, showed };
}

test("a browser that shows every picture states each profile once, at the largest", async () => {
  const { statement } = browser(() => true, true);
  const video = (await statement).video ?? [];

  assert.deepEqual(video.map((entry) => [entry.codec, ...corner(entry)]), [["h264", 52, 3840, 2160, 60], ["hevc", 153, 3840, 2160, 60]]);
});

test("a 4K 24 picture is stated when the browser refuses 4K at 60 and every faster rate", async () => {
  const slowFourK = (picture: Asked) => picture.height <= 1080 || picture.framerate <= 24;
  const { entries } = await stated("h264", "high", slowFourK);

  assert.deepEqual(entries.map(corner), [[52, 3840, 2160, 24], [52, 1920, 1080, 60]]);
});

test("a lower level is stated when the browser refuses the highest, with the rates and sizes it shows at it", async () => {
  const toLevel51 = (picture: Asked) => picture.level <= 51 && (picture.height <= 1080 || picture.framerate <= 30);
  const { entries } = await stated("h264", "high", toLevel51);

  assert.deepEqual(entries.map(corner), [[51, 3840, 2160, 30], [51, 1920, 1080, 60]]);
});

test("every stated entry is a picture the browser showed when asked, and nothing larger or faster", async () => {
  const toLevel51 = (picture: Asked) => picture.level <= 51 && (picture.height <= 1080 || picture.framerate <= 30);
  const { entries, showed } = await stated("h264", "high", toLevel51);

  for (const entry of entries) {
    const asked = showed.some(({ level, width, height, framerate }) => [level, width, height, framerate].join() === corner(entry).join());
    assert.equal(asked, true, corner(entry).join());
  }
  assert.equal(entries.some((entry) => entry.maxLevel > 51), false);
  assert.equal(entries.some((entry) => entry.maxWidth === 3840 && entry.maxFrameRate > 30), false);
});

test("a picture the browser refuses at every size and rate is stated at none, after two questions each", async () => {
  const { statement, asked } = browser(() => false);

  assert.deepEqual((await statement).video, []);
  // The hardest and the easiest picture of H.264 High, and of HEVC Main 10.
  assert.equal(asked.length, 4);
});

test("HDR is stated only at the size and rate it was asked about", async () => {
  // The display shows HDR10 at 1080p up to 30 frames a second, and no HLG.
  const hdrToFullHd = (picture: Asked) => picture.transfer === undefined || (picture.transfer === "pq" && picture.height <= 1080 && picture.framerate <= 30);
  const { entries } = await stated("hevc", "main-10", hdrToFullHd, true);

  assert.deepEqual(entries.map((entry) => [...corner(entry), ...entry.ranges]), [
    [153, 3840, 2160, 60, "sdr"],
    [153, 1920, 1080, 30, "hdr10"],
  ]);
});

test("AV1 and VP9 HDR are stated when the browser takes HDR only under a name that describes the color", async () => {
  // Chrome reads a short AV1 or VP9 name as standard color, so its HDR answer needs primaries, transfer (PQ 16, HLG 18) and matrix.
  const takes = new Set([
    "undefined av01.0.13M.10",
    "pq av01.0.13M.10.0.110.09.16.09.0",
    "hlg av01.0.13M.10.0.110.09.18.09.0",
    "undefined vp09.02.51.10",
    "pq vp09.02.51.10.01.09.16.09.00",
    "hlg vp09.02.51.10.01.09.18.09.00",
  ]);
  const statement = await readStatement({
    canPlayType: () => "maybe",
    decodes: ({ video }) => Promise.resolve(video !== undefined && takes.has(`${video.transferFunction} ${/codecs="([^"]+)"/.exec(video.contentType)?.[1]}`)),
    displayShowsHdr: true,
    mediaSource: false,
  });

  assert.deepEqual((statement.video ?? []).map((entry) => [entry.codec, entry.maxLevel, ...entry.ranges]), [
    ["vp9", 51, "sdr", "hdr10", "hlg"],
    ["av1", 13, "sdr", "hdr10", "hlg"],
  ]);
});
