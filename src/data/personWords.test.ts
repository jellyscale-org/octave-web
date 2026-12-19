import assert from "node:assert/strict";
import { test } from "node:test";
import { words } from "../words.ts";
import { personWords, tabName } from "./personWords.ts";

test("a name of only spaces is spoken of as this account, and its tab is the Account tab", () => {
  const blank = { id: "blank", name: "   " };
  assert.equal(personWords(blank).name, words["who.thisAccount"]());
  assert.equal(personWords(blank).initial, null);
  assert.equal(tabName(blank), words["nav.account"]());
  assert.equal(tabName({ id: "empty", name: "" }), words["nav.account"]());
});

test("a named person keeps their name and initial", () => {
  const robin = { id: "robin", name: "Robin" };
  assert.equal(personWords(robin).name, "Robin");
  assert.equal(personWords(robin).initial, "R");
  assert.equal(tabName(robin), "Robin");
});
