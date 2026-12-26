import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { followPrimaryPress, primaryButton } from "./playPress.ts";

// Node has no page, so a window that passes events on and an element that is or isn't Play stand in for one.
class FakeElement {
  readonly isPlay: boolean;
  constructor(isPlay: boolean) {
    this.isPlay = isPlay;
  }
  closest(selector: string) {
    return this.isPlay && selector === primaryButton ? this : null;
  }
}

const onPlay = { target: new FakeElement(true), button: 0 };
const elsewhere = { target: new FakeElement(false), button: 0 };
const space = { ...onPlay, key: " " };

type Heard = (event: object) => void;

// Follows presses on a page with one change waiting to be made.
function following(context: TestContext) {
  const listeners = new Map<string, Heard>();
  Object.assign(globalThis, {
    Element: FakeElement,
    window: { addEventListener: (name: string, heard: Heard) => listeners.set(name, heard) },
  });
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const press = followPrimaryPress();
  let changes = 0;
  return {
    press,
    send: (name: string, event: object = {}) => listeners.get(name)?.(event),
    change: () => press.afterPress(() => (changes += 1)),
    changes: () => changes,
    later: () => context.mock.timers.tick(1_000),
  };
}

test("a change is made at once when nothing is being pressed", (context) => {
  const page = following(context);
  page.change();
  assert.equal(page.changes(), 1);
});

test("a Space press that clicks nothing ends once the key is up", (context) => {
  const page = following(context);
  page.send("keydown", space);
  page.change();
  page.send("keyup", space);
  assert.equal(page.changes(), 0);
  page.later();
  assert.equal(page.changes(), 1);
});

test("the click a Space press causes, after the key is up, comes before the change", (context) => {
  const page = following(context);
  page.send("keydown", space);
  page.change();
  page.send("keyup", space);
  assert.equal(page.changes(), 0);
  page.send("click", onPlay);
  assert.equal(page.changes(), 1);
  page.later();
  assert.equal(page.changes(), 1);
});

test("a press ends when the window loses focus", (context) => {
  const page = following(context);
  page.send("keydown", space);
  page.change();
  page.send("blur");
  assert.equal(page.changes(), 1);
});

test("a pointer press waits for its click, however long after the pointer is up", (context) => {
  const page = following(context);
  page.send("pointerdown", onPlay);
  page.change();
  page.send("pointerup", onPlay);
  page.later();
  assert.equal(page.changes(), 0);
  page.send("click", onPlay);
  assert.equal(page.changes(), 1);
});

test("a Space let go off Play leaves a pointer press under way", (context) => {
  const page = following(context);
  page.send("pointerdown", onPlay);
  page.change();
  page.send("keyup", { ...elsewhere, key: " " });
  page.later();
  assert.equal(page.changes(), 0);
});

test("nothing changes once the following has stopped", (context) => {
  const page = following(context);
  page.send("keydown", space);
  page.change();
  page.send("keyup", space);
  page.press.stop();
  page.later();
  assert.equal(page.changes(), 0);
});
