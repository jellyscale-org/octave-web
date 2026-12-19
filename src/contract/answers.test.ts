import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decodeContinueWatching, decodeFilmDetails } from "./answers.ts";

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
