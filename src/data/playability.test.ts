import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Version } from "../contract/models.ts";
import { cannotPlayHere, minimumCapOf, nonePlays, versionShown } from "./playability.ts";

interface ContractDocument {
  paths: Record<string, { post?: { responses: Record<string, { content: { "application/json": { example: unknown } } }> } }>;
}

const contract: ContractDocument = JSON.parse(readFileSync(new URL("../../spec/contract/contract.json", import.meta.url), "utf8"));
const published = contract.paths["/api/{version}/titles/{titleId}/playability"]?.post?.responses["200"]?.content["application/json"].example;
assert.ok(published, "the contract has a playability example");

test("the published answer rules out the version it says can't play, with its reason", () => {
  assert.deepEqual([...cannotPlayHere(published)], [["8e3b5021-6d4f-4c0b-9a72-1f3e4d5c6b7a", "device-cannot-play"]]);
});

test("an answer that can't be read rules nothing out", () => {
  const no = { playable: false, reason: "device-cannot-play", action: "choose-another" };
  const unreadable = [
    undefined,
    {},
    { versions: "none" },
    { versions: [{ id: "a" }] },
    { versions: [{ playableHere: no }] },
    { versions: [{ id: "a", playableHere: no }, { id: "b", playableHere: { ...no, playable: true } }] },
    { versions: [{ id: "a", playableHere: { playable: false } }] },
  ];
  for (const body of unreadable) assert.equal(cannotPlayHere(body).size, 0, JSON.stringify(body));
});

function version(id: string): Version {
  return { id, state: "ready", lengthMs: null, picture: null, tracks: null, chapters: null };
}

const ready = [version("first"), version("second"), version("third")];
const cannot = (...ids: string[]) => new Map(ids.map((id) => [id, "device-cannot-play"]));

test("no version stands in while the first can play and the viewer chose none", () => {
  assert.equal(versionShown(ready, undefined, cannot()), undefined);
  assert.equal(versionShown(ready, undefined, cannot("second")), undefined);
});

test("the viewer's version is shown while it plays, and let go when it can't", () => {
  assert.equal(versionShown(ready, "third", cannot("first")), "third");
  assert.equal(versionShown(ready, "third", cannot("third")), undefined);
  assert.equal(versionShown(ready, "gone", cannot()), undefined);
  assert.equal(versionShown(ready, "gone", cannot("first")), "second");
  assert.equal(versionShown([], "third", cannot()), undefined);
});

test("where the first listed can't play, the first that does is shown", () => {
  assert.equal(versionShown(ready, undefined, cannot("first", "second")), "third");
  assert.equal(versionShown(ready, "second", cannot("first", "second")), "third");
  assert.equal(versionShown(ready, undefined, cannot("first", "second", "third")), undefined);
});

test("none plays only when every ready version is ruled out", () => {
  assert.equal(nonePlays(ready, cannot("first", "second")), false);
  assert.equal(nonePlays(ready, cannot("first", "second", "third")), true);
  assert.equal(nonePlays([], cannot()), false);
});

test("the server's smallest data cap is read from its identity, and unknown where it says none", () => {
  const identity = { service: "jellyscale", release: "1", versions: [{ version: "v1", operations: [], minimums: { startPlayback: { maxBitrate: 1_006_800 } } }] };
  assert.equal(minimumCapOf(identity), 1_006_800);
  assert.equal(minimumCapOf({ ...identity, versions: [{ version: "v1", operations: [] }] }), undefined);
  assert.equal(minimumCapOf("not an answer"), undefined);
});
