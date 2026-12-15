import assert from "node:assert/strict";
import test from "node:test";
import { opened, pressed, startedByItself, startsByItself } from "./autoPlay.ts";

// Three pages in a row that started by themselves and were never touched: only then does the player ask first.
test("three pages without a press are followed by a question, not a fourth", () => {
  opened("one");
  assert.equal(startsByItself(), true);

  startedByItself("two");
  opened("two");
  startedByItself("three");
  opened("three");
  assert.equal(startsByItself(), true);

  startedByItself("four");
  opened("four");
  assert.equal(startsByItself(), false);
});

test("a press anywhere in a page starts the count again", () => {
  opened("one");
  startedByItself("two");
  opened("two");
  startedByItself("three");
  opened("three");
  pressed();
  assert.equal(startsByItself(), true);

  startedByItself("four");
  opened("four");
  assert.equal(startsByItself(), true);
});

test("a page says whether the countdown took it there or the viewer opened it", () => {
  startedByItself("two");
  assert.equal(opened("two"), true);
  assert.equal(opened("by-hand"), false);
});

test("a page the viewer opened themselves starts the count again", () => {
  opened("one");
  startedByItself("two");
  opened("two");
  startedByItself("three");
  opened("three");
  opened("chosen-by-hand");
  assert.equal(startsByItself(), true);
});
