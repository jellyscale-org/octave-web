import assert from "node:assert/strict";
import test from "node:test";
import { pictureMark } from "./pictureMark.ts";

const best = (size: string, hdr: string) => pictureMark([{ size, hdr }]);

test("a mark names 4K, HDR and Dolby Vision, every other high range as HDR", () => {
  assert.equal(best("4k", "sdr"), "4K");
  assert.equal(best("1080p", "hdr10"), "HDR");
  assert.equal(best("1080p", "hdr10-plus"), "HDR");
  assert.equal(best("720p", "hlg"), "HDR");
  assert.equal(best("4k", "hdr10"), "4K HDR");
  assert.equal(best("1080p", "dolby-vision"), "Dolby Vision");
  assert.equal(best("4k", "dolby-vision"), "4K Dolby Vision");
});

test("no mark for a standard picture below 4K, an empty answer or a word this release does not know", () => {
  assert.equal(best("1080p", "sdr"), null);
  assert.equal(best("sd", "sdr"), null);
  assert.equal(pictureMark([]), null);
  assert.equal(best("4k", "hdr-next"), null);
  assert.equal(best("8k", "hdr10"), null);
});

test("only the best pair is named, never a mix of two versions", () => {
  assert.equal(pictureMark([{ size: "4k", hdr: "sdr" }, { size: "1080p", hdr: "dolby-vision" }]), "4K");
});
