import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import { sameSubtitle } from "./movedVersion.ts";

function subtitle(id: string, language: string, more: Partial<Track> = {}): Track {
  return { id, language, kind: "subtitle", audioDescription: false, beside: false, channels: null, codec: "subrip", commentary: false, default: false, forced: false, hearingImpaired: false, image: false, text: true, title: null, ...more };
}

// The subtitle picked in the first version, as the version moved to lists it.
function movedTo(picked: string | undefined, tracks: readonly Track[]) {
  const first = { versionId: "first", tracks: [subtitle("english", "eng", { hearingImpaired: true })] };
  return sameSubtitle([first, { versionId: "other", tracks }], picked, "other");
}

test("a subtitle the version moved to lists by the same id stays that one", () => {
  assert.equal(movedTo("english", [subtitle("sdh", "eng", { hearingImpaired: true }), subtitle("english", "eng")]), "english");
});

test("a subtitle listed there by another id is the one of the same kind", () => {
  assert.equal(movedTo("english", [subtitle("plain", "eng"), subtitle("french", "fra", { hearingImpaired: true }), subtitle("sdh", "en", { hearingImpaired: true })]), "sdh");
});

test("a subtitle with no match in the version moved to is not shown as picked", () => {
  assert.equal(movedTo("english", [subtitle("plain", "eng"), subtitle("french", "fra", { hearingImpaired: true })]), undefined);
});

test("nothing picked stays nothing picked", () => {
  assert.equal(movedTo(undefined, [subtitle("english", "eng")]), undefined);
});
