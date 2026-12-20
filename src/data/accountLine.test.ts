import assert from "node:assert/strict";
import { test } from "node:test";
import { accountLine } from "./accountLine.ts";

test("the account's line gives its name and address, or with no name the address and the day it signed in", () => {
  assert.equal(accountLine("Maya André", "media.example.com", Date.UTC(2026, 11, 3, 12)), "Maya André · media.example.com");
  const dated = accountLine(null, "media.example.com", Date.UTC(2026, 11, 3, 12));
  assert.match(dated, /^media\.example\.com · signed in on /);
  assert.match(dated, /3/);
  assert.equal(accountLine(null, "media.example.com", null), "media.example.com");
});

test("under a profile with no name, which shows the account's name, the line is the address alone", () => {
  assert.equal(accountLine("Maya André", "media.example.com", Date.UTC(2026, 11, 3, 12), false), "media.example.com");
  assert.match(accountLine(null, "media.example.com", Date.UTC(2026, 11, 3, 12), false), /^media\.example\.com · signed in on /);
});
