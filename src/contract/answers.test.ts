import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decodeFilmDetails } from "./answers.ts";

interface ContractDocument {
  paths: Record<string, {
    get: { responses: Record<string, { content?: { "application/json"?: { examples?: Record<string, { value: unknown }> } } }> };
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
