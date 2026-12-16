import assert from "node:assert/strict";
import { test } from "node:test";
import { menuBox, menuCap, menuGap, scrollEdges, type MenuPoint } from "./menuPlacement.ts";

const view = { width: 1440, height: 1000, headerBottom: 72 };

// A button 44 tall with its top at the given place, 200 from the window's left; the gap is the caller's.
function button(top: number, left = 200): MenuPoint {
  return { x: left, y: top + 44 + menuGap, flipY: top - menuGap };
}

const tall = { width: 260, height: 1200 };
const short = { width: 260, height: 150 };

test("a menu that fits below its button opens there, 8 below it, at its full height", () => {
  const box = menuBox(button(300), short, view);
  assert.deepEqual(box, { x: 200, y: 352, maxHeight: menuCap });
});

test("a long menu is capped at 360 tall and scrolls, never the window's height", () => {
  const box = menuBox(button(300), tall, view);
  assert.equal(box.y, 352);
  assert.equal(box.maxHeight, menuCap);
});

test("with five rows' room below, a long menu still opens below, capped by that room", () => {
  // The button's foot at 754 and the gap leave 1000 - 8 - 762 = 230 below; above has more, but five rows fit.
  const box = menuBox(button(710), tall, view);
  assert.equal(box.y, 762);
  assert.equal(box.maxHeight, 230);
});

test("with too little room below, it opens above, 8 over the button, and stays clear of the header", () => {
  const box = menuBox(button(850), tall, view);
  // Above: from 72 + 8 to 850 - 8 is 762, capped at 360, ending 8 over the button.
  assert.equal(box.maxHeight, menuCap);
  assert.equal(box.y + menuCap, 842);
});

test("opening above, a menu between the header and its button takes only the room there", () => {
  const box = menuBox(button(300), tall, { ...view, height: 420 });
  // Below: 420 - 8 - 352 is 60. Above: 292 - 80 is 212, more, so above, from 80 down to 292.
  assert.equal(box.maxHeight, 212);
  assert.equal(box.y, 80);
  assert.ok(box.y >= view.headerBottom + 8);
});

test("a short menu above ends 8 over its button, at its own height", () => {
  const box = menuBox(button(900), short, view);
  assert.equal(box.y, 892 - short.height);
  assert.equal(box.y + short.height + menuGap, 900);
});

test("when below has as much room as above, it opens below", () => {
  const box = menuBox({ x: 200, y: 500, flipY: 488 }, tall, { width: 1440, height: 908, headerBottom: 72 });
  // Below: 908 - 8 - 500 = 400 fits the cap, so below.
  assert.equal(box.y, 500);
});

test("with no header showing, the window's top margin is the ceiling", () => {
  const box = menuBox(button(300), tall, { ...view, height: 420, headerBottom: -60 });
  assert.equal(box.y, 8);
  assert.equal(box.maxHeight, 284);
});

test("a menu never leaves the window sideways, keeping 8 clear of each edge", () => {
  assert.equal(menuBox(button(300, 1300), short, view).x, 1440 - 8 - short.width);
  assert.equal(menuBox(button(300, 2), short, view).x, 8);
});

test("a menu ending at its button's right edge lines up with it", () => {
  const box = menuBox({ x: 1400, y: 60, flipY: 4, alignRight: true }, short, { ...view, headerBottom: 0 });
  assert.equal(box.x, 1400 - short.width);
});

test("a list scrolls, with rows hidden past an edge only where it has scrolled from that edge", () => {
  assert.deepEqual(scrollEdges({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 }), { scrolls: false, above: false, below: false });
  assert.deepEqual(scrollEdges({ scrollTop: 0, scrollHeight: 900, clientHeight: 300 }), { scrolls: true, above: false, below: true });
  assert.deepEqual(scrollEdges({ scrollTop: 300, scrollHeight: 900, clientHeight: 300 }), { scrolls: true, above: true, below: true });
  assert.deepEqual(scrollEdges({ scrollTop: 599.5, scrollHeight: 900, clientHeight: 300 }), { scrolls: true, above: true, below: false });
});
