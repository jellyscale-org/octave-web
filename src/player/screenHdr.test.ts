import assert from "node:assert/strict";
import { test } from "node:test";
import type { How } from "../contract/answers.ts";
import type { VideoCapability } from "../contract/models.ts";
import { howItPlays } from "./howItPlays.ts";
import { screenHeldHdr } from "./screenHdr.ts";

const shows = (ranges: string[], maxWidth = 3840, maxHeight = 2160): VideoCapability => (
  { codec: "hevc", profiles: ["main-10"], maxLevel: 153, maxWidth, maxHeight, maxFrameRate: 60, interlaced: false, ranges }
);
const withoutScreen = [shows(["sdr"])];
const withScreen = [shows(["sdr", "hdr10", "hlg"])];

function converted(picture: Partial<How["picture"]> = {}, why = ["picture-not-played", "range-not-played", "standard-range"]): How {
  return {
    as: "converted",
    picture: { sent: "re-encoded", codec: "h264", filmCodec: "hevc", width: 1920, height: 1080, filmWidth: 3840, filmHeight: 2160, hdr: "dolby-vision", sourceProfile: "8.1", shown: "sdr", rangePreservation: "range-conversion", ...picture },
    sound: { sent: "as-it-is" },
    why,
  };
}

const asSent: How = {
  as: "as-it-is",
  picture: { sent: "as-it-is", codec: "hevc", width: 3840, height: 2160, hdr: "hdr10", shown: "sdr", rangePreservation: "full-preservation" },
  sound: { sent: "as-it-is" },
  why: [],
};

function rangeWhy(how: How, stated: VideoCapability[] = withoutScreen, ifHdr = withScreen, pageShowsHdr = true): string | undefined {
  const heldByScreen = screenHeldHdr(how, stated, ifHdr, pageShowsHdr);
  return howItPlays({ how, sound: undefined, subtitles: undefined, heldByScreen }).rows.find((row) => row.part === "Range")?.why;
}

const screenConverted = "This screen isn’t showing HDR, so the picture is converted. If it can, turn on HDR in your display settings, then play this again. Converted to standard range, with colors adjusted to look right on any screen.";
const screenAsSent = "This screen isn’t showing HDR, so this plays in standard range. If it can, turn on HDR in your display settings, then play this again.";

test("a picture converted only because the screen wasn’t showing HDR says so", () => {
  assert.equal(rangeWhy(converted()), screenConverted);
  assert.equal(rangeWhy(converted({ sourceProfile: "7.6" })), screenConverted);
  assert.equal(rangeWhy(converted({ hdr: "hdr10-plus", sourceProfile: undefined })), screenConverted);
});

test("a film sent as it is and shown in standard range for the screen says so", () => {
  assert.equal(rangeWhy(asSent), screenAsSent);
});

test("where HDR on the screen wouldn’t change it, the device’s reason stays", () => {
  const dolbyVision = "This device doesn’t support Dolby Vision, so the picture is converted. Converted to standard range, with colors adjusted to look right on any screen.";
  // Dolby Vision with no HDR10 or HLG picture in it.
  assert.equal(rangeWhy(converted({ sourceProfile: "5.0" })), dolbyVision);
  assert.equal(rangeWhy(converted({ sourceProfile: "8.2" })), dolbyVision);
  assert.equal(rangeWhy(converted({ sourceProfile: undefined })), dolbyVision);
  // An HLG base on a browser that shows only HDR10.
  assert.equal(rangeWhy(converted({ sourceProfile: "8.4" }), withoutScreen, [shows(["sdr", "hdr10"])]), dolbyVision);
  // A browser that can’t play HDR at all, or not at the film’s size.
  assert.equal(rangeWhy(converted(), withoutScreen, withoutScreen), dolbyVision);
  assert.equal(rangeWhy(converted(), withoutScreen, [shows(["sdr", "hdr10"], 1920, 1080)]), dolbyVision);
  // Another reason converts the picture too, known or not.
  assert.equal(rangeWhy(converted({}, ["range-not-played", "frame-rate-not-played"])), "This device doesn’t support Dolby Vision, so the picture is converted.");
  assert.equal(rangeWhy(converted({}, ["range-not-played", "a-new-reason"])), "This device doesn’t support Dolby Vision, so the picture is converted.");
});

test("a Play asked while the screen showed HDR never blames the screen", () => {
  assert.equal(rangeWhy(asSent, withScreen), "This device doesn’t support HDR.");
});

test("a browser that can’t draw HDR on a page keeps the device’s reason, whatever it says of the screen", () => {
  assert.equal(rangeWhy(asSent, withoutScreen, withScreen, false), "This device doesn’t support HDR.");
});
