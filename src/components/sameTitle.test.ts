import assert from "node:assert/strict";
import { test } from "node:test";
import { isSameTitlePage } from "./sameTitle.ts";

const app = "https://octave.example/some/prefix/";

test("a title's own page, or another season of its show, is the same title", () => {
  assert.equal(isSameTitlePage(`${app}#/title/glasshouse`, "/title/glasshouse"), true);
  assert.equal(isSameTitlePage(`${app}#/title/saltmarsh-radio`, "/title/saltmarsh-radio/season/2"), true);
  assert.equal(isSameTitlePage(`${app}#/title/saltmarsh-radio/season/1?filter=x`, "/title/saltmarsh-radio/season/2"), true);
});

test("another title's page, or a page that is no title's, is not", () => {
  assert.equal(isSameTitlePage(`${app}#/title/harbour-lights`, "/title/glasshouse"), false);
  assert.equal(isSameTitlePage(`${app}#/title/glasshouse-2`, "/title/glasshouse"), false);
  assert.equal(isSameTitlePage(`${app}#/`, "/title/glasshouse"), false);
  assert.equal(isSameTitlePage(`${app}#/watch/glasshouse`, "/title/glasshouse"), false);
});
