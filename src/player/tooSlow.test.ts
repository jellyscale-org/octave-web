import assert from "node:assert/strict";
import test from "node:test";
import { words } from "../words.ts";
import { keepVersionChoice, serverAddress, takeVersionChoice, triedVersions, untriedVersion } from "./tooSlow.ts";

const ready = [{ id: "full" }, { id: "small" }];

test("with no version asked for and no answer yet, this play tried the version the title's page shows first", () => {
  const tried = triedVersions(ready, undefined, undefined, []);
  assert.deepEqual(tried, ["full"]);
  assert.equal(untriedVersion(ready, tried), "small");
});

test("with no version asked for, this play tried the version the Play answer named", () => {
  const tried = triedVersions(ready, undefined, "small", []);
  assert.deepEqual(tried, ["small"]);
  assert.equal(untriedVersion(ready, tried), "full");
});

test("a version asked for is the one tried, whatever the Play answer named, so the first one listed is still another to try", () => {
  const tried = triedVersions(ready, "small", "full", []);
  assert.deepEqual(tried, ["small"]);
  assert.equal(untriedVersion(ready, tried), "full");
});

test("a second refused version, after the first, leaves none to try", () => {
  const tried = triedVersions(ready, "small", undefined, ["full"]);
  assert.deepEqual(tried, ["full", "small"]);
  assert.equal(untriedVersion(ready, tried), undefined);
});

test("a film with one version has none other to try", () => {
  assert.equal(untriedVersion([{ id: "only" }], triedVersions([{ id: "only" }], undefined, undefined, [])), undefined);
});

test("the versions tried reach only the title's page they were kept for, and only once", () => {
  keepVersionChoice("film", ["full"]);
  assert.equal(takeVersionChoice("another film"), undefined);
  assert.equal(takeVersionChoice("film"), undefined);
  keepVersionChoice("film", ["full"]);
  assert.deepEqual(takeVersionChoice("film"), ["full"]);
  assert.equal(takeVersionChoice("film"), undefined);
});

test("the server goes by its address, or by “This address” where its address isn't known", () => {
  const line = (host: string) => words["reason.server.machines-too-slow.body"]({ ...serverAddress(host), another: "yes" });
  assert.equal(line("media.example.com"), "media.example.com can’t convert it fast enough to play on this device. Another version may play.");
  assert.equal(line(""), "This address can’t convert it fast enough to play on this device. Another version may play.");
});
