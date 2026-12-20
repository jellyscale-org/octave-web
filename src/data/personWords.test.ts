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

test("a profile with no name is spoken of, and drawn, by the account's own name when the server gives one", () => {
  const unnamed = { id: "unnamed", name: "" };
  assert.equal(personWords(unnamed, "Maya André").name, "Maya André");
  assert.equal(personWords(unnamed, "Maya André").initial, "M");
  assert.equal(tabName(unnamed, "Maya André"), "Maya André");
  assert.equal(tabName({ id: "sam", name: "Sam" }, "Maya André"), "Sam");
});
