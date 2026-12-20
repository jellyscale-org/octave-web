import assert from "node:assert/strict";
import test from "node:test";
import { profileHue } from "./profileHue.ts";

test("a profile's hue is the same for the same id, and never red or rose", () => {
  assert.equal(profileHue("1f8f7c2a-4a63-4b8e-9fd4-6b7f9b4e2a10"), 183);
  assert.equal(profileHue("8c2d5e31-7b9a-4c6d-8e2f-1a3b5c7d9e02"), 88);
  for (let index = 0; index < 500; index += 1) {
    const hue = profileHue(`profile-${index}`);
    assert.ok(hue >= 60 && hue < 270, `hue ${hue} for profile-${index}`);
  }
});
